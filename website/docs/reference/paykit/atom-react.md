---
title: "AtomReact"
description: "Exports `viewOf`, `useQuery`, `useCommand`."
---

> **Source:** [`packages/paykit/src/AtomReact.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit/src/AtomReact.ts#L26)

## viewOf

> **Kind:** Primitive

One query atom as a component reads it: the value, a line for a failure, and
whether it is waiting. The `AsyncResult` is still on `useQuery`'s result for a
component that wants the full state.

### Rendering a query

```typescript
const { data: view, message } = viewOf(result);
```

## useQuery

> **Kind:** Primitive

The React binding for one paykit query atom: `useAtomValue` plus the view a
component renders and the refresh a button calls.

An account is a family member, so `useQuery(billing.entitlements(account))`
on every render reads one atom; the server initial value is what a streamed
render shows before the first read answers.

### A view a component renders

```tsx
import { useQuery } from "@potion.run/paykit/Atom/React";

function Header({ account }: Readonly<{ account: string }>) {
  const { data: view, message, waiting, refresh } = useQuery(billing.entitlements(account));

  return (
    <header>
      <span>{view?.tier ?? "—"}</span>
      <span>{waiting ? "refreshing" : "live"}</span>
      {message === null ? null : <p role="alert">{message}</p>}
      <button onClick={refresh}>Refresh</button>
    </header>
  );
}
```

## useCommand

> **Kind:** Primitive

The React binding for one paykit command atom: the setter that answers a
promise once the command settled, without the caller remembering
`{ mode: "promise" }`.

The promise resolves with the command's settled result; a refusal is a
`Failure` inside it, so a component that wants to branch on the rejection
reads the value. A successful command invalidates the account's reactivity
key, so its views refresh on their own.

### A button that records usage

```tsx
import { useCommand } from "@potion.run/paykit/Atom/React";

function Send({ account }: Readonly<{ account: string }>) {
  const track = useCommand(billing.trackUsage(account));

  return (
    <button onClick={() => track({ feature: "messages", value: 1, idempotencyKey: crypto.randomUUID() })}>
      Send
    </button>
  );
}
```
