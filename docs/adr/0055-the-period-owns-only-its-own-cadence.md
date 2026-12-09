# 0055 — The period owns only the allowance whose cadence is its own

- **Status:** Accepted
- **Date:** 2026-12-08
- **Follows:** [0022](./0022-the-catalog-states-the-price-the-schedule-and-the-rate-card.md), [0039](./0039-a-plan-set-is-a-group-and-a-schedule.md)
- **Amends:** [0022](./0022-the-catalog-states-the-price-the-schedule-and-the-rate-card.md) §4

## Context

[ADR 0022](./0022-the-catalog-states-the-price-the-schedule-and-the-rate-card.md) §4 gave an
allowance a reset schedule independent of the period, and a period close that resets only the
allowances the period owns. The rule that decided "owns" was:

> A monthly or annual allowance with `resetEvery: 1` is the standing's period.

That compares the allowance's cadence against the *words* `month` and `annual`, not against the
standing's interval. On a monthly plan the two agree, so the shortcut was invisible. On an annual
plan they do not:

- a `resets: "month"` allowance is classified as period-owned, so the activation writes no
  `resetAt` for it and `AllowanceRollover` schedules nothing;
- `Entitlements` reports the annual period end as the feature's `resetsAt`;
- the annual close resets the counter twelve months late, not once a month.

A plan that charges annually and grants monthly — `$19,000/year` with `$10/month` of included
usage, or the same shape for a credit-priced feature — cannot be stated. The catalog accepts the
tier and promises a monthly window the runtime never opens.

## Decision

**1. Period-owned means an exact cadence match.** `periodTiedReset(allowance, interval)` is true
only when `resetEvery` is `1` and the allowance's `resets` **is** the standing's interval: `month`
on a monthly plan, `annual` on an annual one. Every other pair owns a window of its own, a monthly
allowance beside an annual price included.

**2. The interval is passed, not inferred.** `resetWindowsOf(allowances, from, interval)` and
`periodTiedReset` take it; `resetOf` reads it from the standing it is given. The standing already
records the interval it was sold with (`PlanRow.interval`, `intervalOf`), so no new state is
needed. An activation passes the interval it is opening, so a trial sold on an annual cadence
computes the same windows its conversion will.

**3. A plan change computes windows on the standing's current interval.** A move changes the plan,
not the period that is open, so `ChangeTier`, `ChangePlans` and `ApplyPlanPhase` compute the reset
windows they record from the interval the standing holds. The next close recomputes them from the
row the change left.

**4. The close keeps a window it does not own.** `resetOf` returns `kept: true` for a monthly
allowance on an annual plan, so the annual `UsageReset` leaves its counter alone and the monthly
`ResetAllowance` chain resets it. This is the rule ADR 0022 §4 already stated for daily and
quarterly allowances; the annual price is not a second exception.

**5. The webhook's plan change inherits the rule.** An active standing that completes a checkout for
another tier moves through `ChangeTier`
([`Webhooks.ts`](../../packages/paykit/src/Webhooks.ts)), so an annual plan bought by an active
monthly one opens its monthly windows from the move rather than waiting for the annual close.

## Consequences

- An annual plan can grant a monthly allowance. The activation records `resetAt` for it,
  `AllowanceRollover` schedules the first `ResetAllowance`, and each `PlanItemReset` schedules the
  next, so the chain is monthly inside a twelve-month period.
- `Entitlements.resetsAt` and `Balance.nextResetAt` report the window, not the period end, for a
  feature whose cadence is not the plan's.
- A trial of an annual tier records the monthly windows its conversion will run on; its close keeps
  those counters, because the conversion is not their boundary.
- `periodTiedReset` and `resetWindowsOf` take an interval. They are internal; the package's public
  surface does not change.
- The Quint model is unchanged: [`windows.qnt`](../../specs/paykit/windows.qnt) already carries
  `periodOwned` per window, and this decision only says which catalog terms set it.

## What this does not decide

- **The credit pool.** `Tier.credits` is the plan's own money grant, and it is replaced at the
  **period** close (`CreditsExpired` plus `PeriodClosed.credits`). A plan billed annually therefore
  grants its included credits once a year, however monthly its usage allowances reset. A monthly
  credit grant on an annual plan needs its own window — a term on the tier, a scheduled reset, and
  a rule for what happens to unspent plan credits at each monthly boundary. That is a separate
  decision; this one makes the allowance windows correct and leaves the pool alone.
- **A monthly window that outlives its period.** A window whose next boundary falls after the
  period ends is harmless: the close recomputes the windows onto the next period, and a standing
  that ends cancels the chain.
