## v0.4.0

### &nbsp;&nbsp;&nbsp;🚨 Breaking Changes

- **paykit**: Split the deploy half into its own entry, and host on a client the app already opened &nbsp;-&nbsp; by **nafees nazik** [<samp>(3e215)</samp>](https://github.com/potion-run/paykit/commit/3e215af)

### &nbsp;&nbsp;&nbsp;🚀 Features

- **paykit**:
  - Explain a definition error in a sentence &nbsp;-&nbsp; by **nafees nazik** [<samp>(db8fa)</samp>](https://github.com/potion-run/paykit/commit/db8faac)
  - A test world, and every catalog problem at once &nbsp;-&nbsp; by **nafees nazik** [<samp>(d515b)</samp>](https://github.com/potion-run/paykit/commit/d515b31)
  - Ship a `paykit` binary for migrate and doctor &nbsp;-&nbsp; by **nafees nazik** [<samp>(40075)</samp>](https://github.com/potion-run/paykit/commit/400756d)
  - A React entry for the Atom client &nbsp;-&nbsp; by **nafees nazik** [<samp>(879ab)</samp>](https://github.com/potion-run/paykit/commit/879aba4)
  - The operator surface as atoms, and both Apis as effect/ui &nbsp;-&nbsp; by **nafees nazik** [<samp>(cf587)</samp>](https://github.com/potion-run/paykit/commit/cf58787)
  - A command's refresh reads its own write &nbsp;-&nbsp; by **nafees nazik** [<samp>(8b435)</samp>](https://github.com/potion-run/paykit/commit/8b4356b)
  - One binary, a typed migration env, and machine-readable output &nbsp;-&nbsp; by **nafees nazik** [<samp>(82654)</samp>](https://github.com/potion-run/paykit/commit/8265417)

### &nbsp;&nbsp;&nbsp;🐞 Bug Fixes

- **paykit**:
  - Refuse `migrate: true` when the host applies the schema &nbsp;-&nbsp; by **nafees nazik** [<samp>(4b3a2)</samp>](https://github.com/potion-run/paykit/commit/4b3a236)
  - Give the derived CLI its calls, and keep its help reachable &nbsp;-&nbsp; by **nafees nazik** [<samp>(6eee4)</samp>](https://github.com/potion-run/paykit/commit/6eee4d2)
  - One erasure for the Api transport, and schemas in the manifest &nbsp;-&nbsp; by **nafees nazik** [<samp>(b62e7)</samp>](https://github.com/potion-run/paykit/commit/b62e7a7)
  - Keep a SQL alias's case on Postgres &nbsp;-&nbsp; by **nafees nazik** [<samp>(8e9c6)</samp>](https://github.com/potion-run/paykit/commit/8e9c602)

##### &nbsp;&nbsp;&nbsp;&nbsp;[View changes on GitHub](https://github.com/potion-run/paykit/compare/v0.3.0...v0.4.0)

---

## v0.3.0

### &nbsp;&nbsp;&nbsp;🚨 Breaking Changes

- **paykit**:
  - Port to Alchemy 2.0.0-beta.88 &nbsp;-&nbsp; by **nafees nazik** [<samp>(69fd5)</samp>](https://github.com/potion-run/paykit/commit/69fd577)
  - Declare providers as tags and compose deployments in one layer &nbsp;-&nbsp; by **nafees nazik** [<samp>(90ece)</samp>](https://github.com/potion-run/paykit/commit/90ecea8)

##### &nbsp;&nbsp;&nbsp;&nbsp;[View changes on GitHub](https://github.com/potion-run/paykit/compare/v0.2.0...v0.3.0)

---

## v0.2.0

### &nbsp;&nbsp;&nbsp;🚨 Breaking Changes

- **paykit**:
  - Remove the Foldkit console package &nbsp;-&nbsp; by **nafees nazik** [<samp>(4a60b)</samp>](https://github.com/potion-run/paykit/commit/4a60b9d)
  - Unify the provider API and port to Alchemy beta.87 &nbsp;-&nbsp; by **nafees nazik** [<samp>(d2d6e)</samp>](https://github.com/potion-run/paykit/commit/d2d6ef1)

### &nbsp;&nbsp;&nbsp;🚀 Features

- **website**: Add wrangler config for Cloudflare Workers dashboard deploy &nbsp;-&nbsp; by **nafees nazik** [<samp>(44a9d)</samp>](https://github.com/potion-run/paykit/commit/44a9daf)

##### &nbsp;&nbsp;&nbsp;&nbsp;[View changes on GitHub](https://github.com/potion-run/paykit/compare/v0.1.1...v0.2.0)

---

## v0.1.1

### &nbsp;&nbsp;&nbsp;🚨 Breaking Changes

- **paykit**: Implement the billing model, catalog, and provider adapters &nbsp;-&nbsp; by **nafees nazik** [<samp>(4ef3b)</samp>](https://github.com/potion-run/paykit/commit/4ef3b63)

### &nbsp;&nbsp;&nbsp;🚀 Features

- Init &nbsp;-&nbsp; by **nafees nazik** [<samp>(6827e)</samp>](https://github.com/potion-run/paykit/commit/6827e4a)
- Update examples &nbsp;-&nbsp; by **nafees nazik** [<samp>(f0787)</samp>](https://github.com/potion-run/paykit/commit/f07878f)
- Update ui &nbsp;-&nbsp; by **nafees nazik** [<samp>(839b5)</samp>](https://github.com/potion-run/paykit/commit/839b522)
- Add atom &nbsp;-&nbsp; by **nafees nazik** [<samp>(10f3e)</samp>](https://github.com/potion-run/paykit/commit/10f3e0c)
- Add topup &nbsp;-&nbsp; by **nafees nazik** [<samp>(b1519)</samp>](https://github.com/potion-run/paykit/commit/b1519c8)
- **billing-example**:
  - Serve checkout and webhooks from one provider config &nbsp;-&nbsp; by **nafees nazik** [<samp>(b5a23)</samp>](https://github.com/potion-run/paykit/commit/b5a2364)
- **examples**:
  - Sell a catalog through a Polar-provisioned product &nbsp;-&nbsp; by **nafees nazik** [<samp>(87409)</samp>](https://github.com/potion-run/paykit/commit/8740949)
  - Bill a real product end to end in the saas example &nbsp;-&nbsp; by **nafees nazik** [<samp>(cbb2c)</samp>](https://github.com/potion-run/paykit/commit/cbb2ccd)
  - **admin**: Sign in with a cookie and push live reads &nbsp;-&nbsp; by **nafees nazik** [<samp>(75647)</samp>](https://github.com/potion-run/paykit/commit/756474d)
- **paykit**:
  - Run migrations through Alchemy's registry and expand SQL coverage &nbsp;-&nbsp; by **nafees nazik** [<samp>(5defe)</samp>](https://github.com/potion-run/paykit/commit/5defe77)
  - Add holds, guards, read models and the billing example &nbsp;-&nbsp; by **nafees nazik** [<samp>(d5fbd)</samp>](https://github.com/potion-run/paykit/commit/d5fbd35)
  - Host the whole model on SQL and adapt Stripe and Polar &nbsp;-&nbsp; by **nafees nazik** [<samp>(1ab09)</samp>](https://github.com/potion-run/paykit/commit/1ab0912)
  - Charge the proration, count dunning, and hand Polar to its package &nbsp;-&nbsp; by **nafees nazik** [<samp>(49576)</samp>](https://github.com/potion-run/paykit/commit/4957676)
  - Show a proration and the invoice it was billed on &nbsp;-&nbsp; by **nafees nazik** [<samp>(d3dab)</samp>](https://github.com/potion-run/paykit/commit/d3dabf2)
  - Refuse a second provider, and let Polar webhooks move a standing &nbsp;-&nbsp; by **nafees nazik** [<samp>(78e8f)</samp>](https://github.com/potion-run/paykit/commit/78e8f6d)
  - Run two providers in one Stack, keyed by the name `refs` already uses &nbsp;-&nbsp; by **nafees nazik** [<samp>(c27e7)</samp>](https://github.com/potion-run/paykit/commit/c27e778)
  - Make the webhook edge a binding &nbsp;-&nbsp; by **nafees nazik** [<samp>(2441a)</samp>](https://github.com/potion-run/paykit/commit/2441aa1)
  - Refuse a stack's state when the shape moved on &nbsp;-&nbsp; by **nafees nazik** [<samp>(fddc6)</samp>](https://github.com/potion-run/paykit/commit/fddc689)
  - An allowance that never runs out, and a feature that is on or off &nbsp;-&nbsp; by **nafees nazik** [<samp>(cade1)</samp>](https://github.com/potion-run/paykit/commit/cade135)
  - Carry an unspent allowance into the next period &nbsp;-&nbsp; by **nafees nazik** [<samp>(ee713)</samp>](https://github.com/potion-run/paykit/commit/ee71357)
  - Price a feature in credits, and let a tier grant the pool &nbsp;-&nbsp; by **nafees nazik** [<samp>(166c9)</samp>](https://github.com/potion-run/paykit/commit/166c977)
  - A hold is an entity with an id, and one call settles it &nbsp;-&nbsp; by **nafees nazik** [<samp>(e3b39)</samp>](https://github.com/potion-run/paykit/commit/e3b39db)
  - Give every reservation an addressable id &nbsp;-&nbsp; by **nafees nazik** [<samp>(f1d3c)</samp>](https://github.com/potion-run/paykit/commit/f1d3cf4)
  - Cap what a period may bill, in the feature's own unit &nbsp;-&nbsp; by **nafees nazik** [<samp>(26143)</samp>](https://github.com/potion-run/paykit/commit/2614374)
  - Sell prepaid credit packs and prove the model with properties &nbsp;-&nbsp; by **nafees nazik** [<samp>(b94f3)</samp>](https://github.com/potion-run/paykit/commit/b94f3f4)
  - Spend a prepaid pack before a plan exists &nbsp;-&nbsp; by **nafees nazik** [<samp>(60256)</samp>](https://github.com/potion-run/paykit/commit/60256c2)
  - Push signed events through an outbound policy &nbsp;-&nbsp; by **nafees nazik** [<samp>(40c2a)</samp>](https://github.com/potion-run/paykit/commit/40c2ad3)
  - Report a period's usage at the price each unit was recorded at &nbsp;-&nbsp; by **nafees nazik** [<samp>(26a08)</samp>](https://github.com/potion-run/paykit/commit/26a08bc)
  - Date a list page and offer only the tier changes predict accepts &nbsp;-&nbsp; by **nafees nazik** [<samp>(11f58)</samp>](https://github.com/potion-run/paykit/commit/11f5845)
  - Schedule a tier change for the period boundary &nbsp;-&nbsp; by **nafees nazik** [<samp>(54d74)</samp>](https://github.com/potion-run/paykit/commit/54d74a1)
  - Read an account's holds from the admin port &nbsp;-&nbsp; by **nafees nazik** [<samp>(d4e1a)</samp>](https://github.com/potion-run/paykit/commit/d4e1af5)
  - Withdraw a scheduled tier change, and apply it as the new period it is &nbsp;-&nbsp; by **nafees nazik** [<samp>(302cb)</samp>](https://github.com/potion-run/paykit/commit/302cb36)
  - Rebuild SQL consumers from history and reset generations &nbsp;-&nbsp; by **nafees nazik** [<samp>(5ac43)</samp>](https://github.com/potion-run/paykit/commit/5ac43d1)
  - Buy a pack when a credit spend crosses a threshold &nbsp;-&nbsp; by **nafees nazik** [<samp>(862f9)</samp>](https://github.com/potion-run/paykit/commit/862f9d0)
  - Fold an account's events into a usage timeline &nbsp;-&nbsp; by **nafees nazik** [<samp>(2ae3b)</samp>](https://github.com/potion-run/paykit/commit/2ae3b9e)
  - Name every runtime binding for its command &nbsp;-&nbsp; by **nafees nazik** [<samp>(c7430)</samp>](https://github.com/potion-run/paykit/commit/c743073)
  - Validate one billing declaration into three derived surfaces &nbsp;-&nbsp; by **nafees nazik** [<samp>(e6eec)</samp>](https://github.com/potion-run/paykit/commit/e6eec25)
  - Authenticate a route outside the Api and scope a refusal &nbsp;-&nbsp; by **nafees nazik** [<samp>(eddcc)</samp>](https://github.com/potion-run/paykit/commit/eddcc4f)
  - Refund a charge, capped by what the log recorded &nbsp;-&nbsp; by **nafees nazik** [<samp>(a18b6)</samp>](https://github.com/potion-run/paykit/commit/a18b667)
  - Make the standing, hold and webhook state machines explicit &nbsp;-&nbsp; by **nafees nazik** [<samp>(02ebe)</samp>](https://github.com/potion-run/paykit/commit/02ebe4a)
  - Express the catalog's prices, schedules and quantities &nbsp;-&nbsp; by **nafees nazik** [<samp>(aa3d1)</samp>](https://github.com/potion-run/paykit/commit/aa3d1d4)
  - Let the vendor own a subscription item's seat quantity &nbsp;-&nbsp; by **nafees nazik** [<samp>(a36ac)</samp>](https://github.com/potion-run/paykit/commit/a36aca0)
  - Meter package and ladder prices and quote in standing currency &nbsp;-&nbsp; by **nafees nazik** [<samp>(e03ed)</samp>](https://github.com/potion-run/paykit/commit/e03ed96)
  - Retry a failed payment on a dunning ladder &nbsp;-&nbsp; by **nafees nazik** [<samp>(88966)</samp>](https://github.com/potion-run/paykit/commit/8896659)
  - Let a tier state its whole top-up line &nbsp;-&nbsp; by **nafees nazik** [<samp>(f520f)</samp>](https://github.com/potion-run/paykit/commit/f520fe7)
  - Record a refill that could not be bought &nbsp;-&nbsp; by **nafees nazik** [<samp>(6ace3)</samp>](https://github.com/potion-run/paykit/commit/6ace3f4)
  - Serve the deploy's catalog so a browser needs no copy &nbsp;-&nbsp; by **nafees nazik** [<samp>(d92cf)</samp>](https://github.com/potion-run/paykit/commit/d92cf7f)
  - Serve the deployment's paths as one handler &nbsp;-&nbsp; by **nafees nazik** [<samp>(4482f)</samp>](https://github.com/potion-run/paykit/commit/4482f37)
  - Record a refund the provider reverses &nbsp;-&nbsp; by **nafees nazik** [<samp>(f12f5)</samp>](https://github.com/potion-run/paykit/commit/f12f565)
  - Retry a failed refill on the tier's budget &nbsp;-&nbsp; by **nafees nazik** [<samp>(f6539)</samp>](https://github.com/potion-run/paykit/commit/f653960)
  - Revoke credits in the refund call that takes the money back &nbsp;-&nbsp; by **nafees nazik** [<samp>(3e149)</samp>](https://github.com/potion-run/paykit/commit/3e14963)
  - Refuse a cross-origin unsafe request in the guard &nbsp;-&nbsp; by **nafees nazik** [<samp>(7659c)</samp>](https://github.com/potion-run/paykit/commit/7659c0f)
  - Model the spend path in Quint and gate it &nbsp;-&nbsp; by **nafees nazik** [<samp>(a39bb)</samp>](https://github.com/potion-run/paykit/commit/a39bb7b)
  - Model the period boundary in Quint &nbsp;-&nbsp; by **nafees nazik** [<samp>(65568)</samp>](https://github.com/potion-run/paykit/commit/6556801)
  - Add plan operations, balance vocabulary and lifecycle models &nbsp;-&nbsp; by **nafees nazik** [<samp>(e072a)</samp>](https://github.com/potion-run/paykit/commit/e072a9c)
  - Land plan operations, balance sources and the balances API &nbsp;-&nbsp; by **nafees nazik** [<samp>(869a6)</samp>](https://github.com/potion-run/paykit/commit/869a654)
  - Model the plan set and multi-phase schedules &nbsp;-&nbsp; by **nafees nazik** [<samp>(00b81)</samp>](https://github.com/potion-run/paykit/commit/00b81ff)
  - Model entities and balance transfer &nbsp;-&nbsp; by **nafees nazik** [<samp>(fb3de)</samp>](https://github.com/potion-run/paykit/commit/fb3de16)
  - Add customer controls with a spend ceiling and usage alerts &nbsp;-&nbsp; by **nafees nazik** [<samp>(2b59a)</samp>](https://github.com/potion-run/paykit/commit/2b59a9a)
  - Model the plan set and multi-phase schedules &nbsp;-&nbsp; by **nafees nazik** [<samp>(2e8bf)</samp>](https://github.com/potion-run/paykit/commit/2e8bfc6)
  - Model entities, pooled scopes and balance transfer &nbsp;-&nbsp; by **nafees nazik** [<samp>(70d90)</samp>](https://github.com/potion-run/paykit/commit/70d9077)
  - Land the plan set and the phase schedule in the standing &nbsp;-&nbsp; by **nafees nazik** [<samp>(bc637)</samp>](https://github.com/potion-run/paykit/commit/bc637af)
  - Land the plan set and the phase schedule in the standing &nbsp;-&nbsp; by **nafees nazik** [<samp>(f778a)</samp>](https://github.com/potion-run/paykit/commit/f778a8d)
  - Sell grouped and add-on plans through the catalog builders &nbsp;-&nbsp; by **nafees nazik** [<samp>(e0ee3)</samp>](https://github.com/potion-run/paykit/commit/e0ee359)
  - Accept bespoke allowances under a custom plan &nbsp;-&nbsp; by **nafees nazik** [<samp>(1b3c2)</samp>](https://github.com/potion-run/paykit/commit/1b3c222)
  - Scope balances to entities and move units with one transfer &nbsp;-&nbsp; by **nafees nazik** [<samp>(95e90)</samp>](https://github.com/potion-run/paykit/commit/95e90e8)
  - Surface entity scopes and balance transfers &nbsp;-&nbsp; by **nafees nazik** [<samp>(2ff15)</samp>](https://github.com/potion-run/paykit/commit/2ff150e)
  - Carry custom plan quotes through checkout and price the deal &nbsp;-&nbsp; by **nafees nazik** [<samp>(80ace)</samp>](https://github.com/potion-run/paykit/commit/80ace3c)
  - Apply a seat reduction's credit to the next quantity charge &nbsp;-&nbsp; by **nafees nazik** [<samp>(bfb76)</samp>](https://github.com/potion-run/paykit/commit/bfb76be)
  - Finish the plan set with multi-plan moves and group cancellation &nbsp;-&nbsp; by **nafees nazik** [<samp>(d28d6)</samp>](https://github.com/potion-run/paykit/commit/d28d675)
  - Version a plan so a move is its migration &nbsp;-&nbsp; by **nafees nazik** [<samp>(2920f)</samp>](https://github.com/potion-run/paykit/commit/2920fb1)
  - Add setupPayment to the Payments port &nbsp;-&nbsp; by **nafees nazik** [<samp>(a77d8)</samp>](https://github.com/potion-run/paykit/commit/a77d82d)
  - Refuse a move that writes an older plan generation &nbsp;-&nbsp; by **nafees nazik** [<samp>(d981a)</samp>](https://github.com/potion-run/paykit/commit/d981ae4)
  - Let a custom plan be a group's fallback and key quotes by reference &nbsp;-&nbsp; by **nafees nazik** [<samp>(fa352)</samp>](https://github.com/potion-run/paykit/commit/fa352a4)
  - Create a customer before it buys &nbsp;-&nbsp; by **nafees nazik** [<samp>(a91c9)</samp>](https://github.com/potion-run/paykit/commit/a91c9de)
  - Surface a stale plan generation as a typed refusal &nbsp;-&nbsp; by **nafees nazik** [<samp>(d805c)</samp>](https://github.com/potion-run/paykit/commit/d805cdc)
  - Join a plan id on the deployment &nbsp;-&nbsp; by **nafees nazik** [<samp>(0fa48)</samp>](https://github.com/potion-run/paykit/commit/0fa485a)
  - Give each add-on its own balance source &nbsp;-&nbsp; by **nafees nazik** [<samp>(5756d)</samp>](https://github.com/potion-run/paykit/commit/5756de4)
  - Export the postgres executor and type the end API &nbsp;-&nbsp; by **nafees nazik** [<samp>(661ce)</samp>](https://github.com/potion-run/paykit/commit/661ce2d)
  - Derive the billing schema from a typed description &nbsp;-&nbsp; by **nafees nazik** [<samp>(6c56f)</samp>](https://github.com/potion-run/paykit/commit/6c56fec)
  - Run migrations through the executor's async half &nbsp;-&nbsp; by **nafees nazik** [<samp>(935a5)</samp>](https://github.com/potion-run/paykit/commit/935a5b3)
  - Give the billing database one port and a converged schema &nbsp;-&nbsp; by **nafees nazik** [<samp>(b2031)</samp>](https://github.com/potion-run/paykit/commit/b20312d)
  - Adopt a Drizzle pool and prove auth and billing share a database &nbsp;-&nbsp; by **nafees nazik** [<samp>(6cbbd)</samp>](https://github.com/potion-run/paykit/commit/6cbbdc3)
  - Add the MySQL dialect and the Drizzle and MySQL hosts &nbsp;-&nbsp; by **nafees nazik** [<samp>(f555b)</samp>](https://github.com/potion-run/paykit/commit/f555b82)
  - Migrate from the declaration, with no committed SQL files &nbsp;-&nbsp; by **nafees nazik** [<samp>(07e0f)</samp>](https://github.com/potion-run/paykit/commit/07e0f05)
  - Install the auto top-up policy from the world &nbsp;-&nbsp; by **nafees nazik** [<samp>(af56f)</samp>](https://github.com/potion-run/paykit/commit/af56f37)
  - Validate billing at every entry point and converge the webhook endpoint &nbsp;-&nbsp; by **nafees nazik** [<samp>(1cd1d)</samp>](https://github.com/potion-run/paykit/commit/1cd1d01)
  - Carry customer identity in the list read &nbsp;-&nbsp; by **nafees nazik** [<samp>(002c0)</samp>](https://github.com/potion-run/paykit/commit/002c002)
- **paykit,paykit-polar,paykit-stripe**:
  - Own the webhook endpoint as a resource &nbsp;-&nbsp; by **nafees nazik** [<samp>(df8dc)</samp>](https://github.com/potion-run/paykit/commit/df8dc09)
- **paykit-admin**:
  - Add the Foldkit admin adapter and console &nbsp;-&nbsp; by **nafees nazik** [<samp>(33735)</samp>](https://github.com/potion-run/paykit/commit/33735c0)
  - Add a runnable Alchemy and Foldkit example &nbsp;-&nbsp; by **nafees nazik** [<samp>(68ef7)</samp>](https://github.com/potion-run/paykit/commit/68ef754)
  - Quote and apply a tier change on the server &nbsp;-&nbsp; by **nafees nazik** [<samp>(d68bd)</samp>](https://github.com/potion-run/paykit/commit/d68bdf9)
  - Keep typed failures and transport reasons &nbsp;-&nbsp; by **nafees nazik** [<samp>(113aa)</samp>](https://github.com/potion-run/paykit/commit/113aa97)
  - Keep navigation in the URL and date the list &nbsp;-&nbsp; by **nafees nazik** [<samp>(ab3a5)</samp>](https://github.com/potion-run/paykit/commit/ab3a52c)
  - Page the URL, show holds and ask the model &nbsp;-&nbsp; by **nafees nazik** [<samp>(37d77)</samp>](https://github.com/potion-run/paykit/commit/37d770b)
  - Add the event lab and a shadcn UI kit &nbsp;-&nbsp; by **nafees nazik** [<samp>(9b1ca)</samp>](https://github.com/potion-run/paykit/commit/9b1ca1e)
  - Refund an account over the console RPC &nbsp;-&nbsp; by **nafees nazik** [<samp>(b3ad1)</samp>](https://github.com/potion-run/paykit/commit/b3ad12f)
  - Reverse a refund from the refunds panel &nbsp;-&nbsp; by **nafees nazik** [<samp>(7a461)</samp>](https://github.com/potion-run/paykit/commit/7a46142)
  - Make the console customer-first &nbsp;-&nbsp; by **nafees nazik** [<samp>(3bd67)</samp>](https://github.com/potion-run/paykit/commit/3bd6741)
- **paykit-polar**:
  - Bill a proration, and prove the loop end to end &nbsp;-&nbsp; by **nafees nazik** [<samp>(1b02b)</samp>](https://github.com/potion-run/paykit/commit/1b02b08)
  - Let Polar own the subscription's seat count &nbsp;-&nbsp; by **nafees nazik** [<samp>(99983)</samp>](https://github.com/potion-run/paykit/commit/99983b2)
  - Join provisioning and the provider in PolarBilling &nbsp;-&nbsp; by **nafees nazik** [<samp>(e1869)</samp>](https://github.com/potion-run/paykit/commit/e1869a6)
  - Resolve the deploy's token through Alchemy's profile &nbsp;-&nbsp; by **nafees nazik** [<samp>(707e7)</samp>](https://github.com/potion-run/paykit/commit/707e7cf)
- **paykit-stripe**:
  - Stripe as a paykit provider, in one call &nbsp;-&nbsp; by **nafees nazik** [<samp>(8a3a9)</samp>](https://github.com/potion-run/paykit/commit/8a3a94c)
  - Provision the prices from the catalog, and sell by lookup key &nbsp;-&nbsp; by **nafees nazik** [<samp>(4cf7b)</samp>](https://github.com/potion-run/paykit/commit/4cf7b49)
  - Name the prices a catalog no longer declares &nbsp;-&nbsp; by **nafees nazik** [<samp>(ddd48)</samp>](https://github.com/potion-run/paykit/commit/ddd4839)
  - Archive the prices a catalog no longer declares &nbsp;-&nbsp; by **nafees nazik** [<samp>(e7623)</samp>](https://github.com/potion-run/paykit/commit/e7623d0)
- **spec**:
  - Model-check the period report and the store's log &nbsp;-&nbsp; by **nafees nazik** [<samp>(fb1c0)</samp>](https://github.com/potion-run/paykit/commit/fb1c07b)
  - Model the split report and the credit pool across a close &nbsp;-&nbsp; by **nafees nazik** [<samp>(63054)</samp>](https://github.com/potion-run/paykit/commit/63054bd)
  - Judge a pooled draw by one money ceiling &nbsp;-&nbsp; by **nafees nazik** [<samp>(5f91d)</samp>](https://github.com/potion-run/paykit/commit/5f91d2e)
- **website**:
  - Scaffold the Nimbus docs site &nbsp;-&nbsp; by **nafees nazik** [<samp>(0e29a)</samp>](https://github.com/potion-run/paykit/commit/0e29a39)
  - Replace Nimbus with Blume &nbsp;-&nbsp; by **nafees nazik** [<samp>(e06e8)</samp>](https://github.com/potion-run/paykit/commit/e06e84e)

### &nbsp;&nbsp;&nbsp;🐞 Bug Fixes

- Agent ignore &nbsp;-&nbsp; by **nafees nazik** [<samp>(f7937)</samp>](https://github.com/potion-run/paykit/commit/f793700)
- Dashboard &nbsp;-&nbsp; by **nafees nazik** [<samp>(0623b)</samp>](https://github.com/potion-run/paykit/commit/0623b7a)
- Keep the bump's per-file logs off stdout &nbsp;-&nbsp; by **nafees nazik** [<samp>(58a08)</samp>](https://github.com/potion-run/paykit/commit/58a0816)
- **examples**:
  - Inject the store clock and retire Date.now defaults &nbsp;-&nbsp; by **nafees nazik** [<samp>(da265)</samp>](https://github.com/potion-run/paykit/commit/da26570)
  - Record the saas ledger as D1 and inject its store clock &nbsp;-&nbsp; by **nafees nazik** [<samp>(61cae)</samp>](https://github.com/potion-run/paykit/commit/61cae60)
- **paykit**:
  - Make the subscription lifecycle terminal, reset and retry edges explicit &nbsp;-&nbsp; by **nafees nazik** [<samp>(d1e78)</samp>](https://github.com/potion-run/paykit/commit/d1e78fe)
  - Make the webhook edge idempotent, not order-inventing &nbsp;-&nbsp; by **nafees nazik** [<samp>(651e8)</samp>](https://github.com/potion-run/paykit/commit/651e8de)
  - Charge postpaid usage at its own position, and prove it &nbsp;-&nbsp; by **nafees nazik** [<samp>(9e7d3)</samp>](https://github.com/potion-run/paykit/commit/9e7d392)
  - Publish a decision only on the version it was made on &nbsp;-&nbsp; by **nafees nazik** [<samp>(51b62)</samp>](https://github.com/potion-run/paykit/commit/51b62f9)
  - Refuse a downgrade only for an allowance that blocks &nbsp;-&nbsp; by **nafees nazik** [<samp>(4d75a)</samp>](https://github.com/potion-run/paykit/commit/4d75a1d)
  - Compare a doctor rebuild by value, not by JSON key order &nbsp;-&nbsp; by **nafees nazik** [<samp>(f5632)</samp>](https://github.com/potion-run/paykit/commit/f563278)
  - Keep what a never-resetting allowance billed across a close &nbsp;-&nbsp; by **nafees nazik** [<samp>(5d08c)</samp>](https://github.com/potion-run/paykit/commit/5d08cbd)
  - Keep the row's money and judgement in step with the period &nbsp;-&nbsp; by **nafees nazik** [<samp>(0c6ef)</samp>](https://github.com/potion-run/paykit/commit/0c6ef4f)
  - A trial deadline is the period's end, so it only moves forward &nbsp;-&nbsp; by **nafees nazik** [<samp>(a3071)</samp>](https://github.com/potion-run/paykit/commit/a307150)
  - Refuse a tier change into a ceiling the period already passed &nbsp;-&nbsp; by **nafees nazik** [<samp>(0914a)</samp>](https://github.com/potion-run/paykit/commit/0914ae6)
  - Offer a tier change only where ChangeTier would accept it &nbsp;-&nbsp; by **nafees nazik** [<samp>(6a055)</samp>](https://github.com/potion-run/paykit/commit/6a055dc)
  - Compare every allowance field in the catalog guard &nbsp;-&nbsp; by **nafees nazik** [<samp>(e87ae)</samp>](https://github.com/potion-run/paykit/commit/e87ae77)
  - Upgrade older stack state and refuse newer state &nbsp;-&nbsp; by **nafees nazik** [<samp>(6692f)</samp>](https://github.com/potion-run/paykit/commit/6692fa1)
  - Serialize SQL writers and allocate outbox ids in the database &nbsp;-&nbsp; by **nafees nazik** [<samp>(91b77)</samp>](https://github.com/potion-run/paykit/commit/91b77ef)
  - Charge a proration under a stable idempotency key &nbsp;-&nbsp; by **nafees nazik** [<samp>(7bd12)</samp>](https://github.com/potion-run/paykit/commit/7bd120a)
  - Apply a scheduled grant at the boundary it starts &nbsp;-&nbsp; by **nafees nazik** [<samp>(0e525)</samp>](https://github.com/potion-run/paykit/commit/0e5257e)
  - Page accounts in the order the cursor compares &nbsp;-&nbsp; by **nafees nazik** [<samp>(dfac6)</samp>](https://github.com/potion-run/paykit/commit/dfac67d)
  - Prove the price, quantity, reset and rate-card rules &nbsp;-&nbsp; by **nafees nazik** [<samp>(dd819)</samp>](https://github.com/potion-run/paykit/commit/dd81961)
  - Answer the quantity a no-op seat change holds &nbsp;-&nbsp; by **nafees nazik** [<samp>(44ecf)</samp>](https://github.com/potion-run/paykit/commit/44ecf7e)
  - Let a lock answer the spend-limit refusal, and alert credit spends &nbsp;-&nbsp; by **nafees nazik** [<samp>(59655)</samp>](https://github.com/potion-run/paykit/commit/5965555)
  - Apply the customer-controls review &nbsp;-&nbsp; by **nafees nazik** [<samp>(b311a)</samp>](https://github.com/potion-run/paykit/commit/b311a7d)
  - Tie proration invoices to the change they settle &nbsp;-&nbsp; by **nafees nazik** [<samp>(b753f)</samp>](https://github.com/potion-run/paykit/commit/b753f2f)
  - Tolerate a standing with no plan set in the version guard &nbsp;-&nbsp; by **nafees nazik** [<samp>(cc431)</samp>](https://github.com/potion-run/paykit/commit/cc4315b)
  - Refuse newer BillingStack state on diff and reconcile &nbsp;-&nbsp; by **nafees nazik** [<samp>(3c6b7)</samp>](https://github.com/potion-run/paykit/commit/3c6b7a3)
  - Refuse stale plan phases and verify entity rows &nbsp;-&nbsp; by **nafees nazik** [<samp>(6ac55)</samp>](https://github.com/potion-run/paykit/commit/6ac550d)
  - Match mounts by segment and honor the postgres schema &nbsp;-&nbsp; by **nafees nazik** [<samp>(94c7a)</samp>](https://github.com/potion-run/paykit/commit/94c7ad2)
  - Guard a plan set against forged catalog terms &nbsp;-&nbsp; by **nafees nazik** [<samp>(c9056)</samp>](https://github.com/potion-run/paykit/commit/c905686)
  - Model stale plan versions and share the initial version &nbsp;-&nbsp; by **nafees nazik** [<samp>(de73a)</samp>](https://github.com/potion-run/paykit/commit/de73a1a)
  - Record D1 and Durable Object stores, document the audit fixes &nbsp;-&nbsp; by **nafees nazik** [<samp>(549ec)</samp>](https://github.com/potion-run/paykit/commit/549ec6e)
  - Judge a pooled draw by the pool's terms &nbsp;-&nbsp; by **nafees nazik** [<samp>(0342d)</samp>](https://github.com/potion-run/paykit/commit/0342dc1)
  - Judge a split draw by one money ceiling &nbsp;-&nbsp; by **nafees nazik** [<samp>(10c98)</samp>](https://github.com/potion-run/paykit/commit/10c9874)
  - Drain the outbox by instance instead of a global page &nbsp;-&nbsp; by **nafees nazik** [<samp>(bb2a8)</samp>](https://github.com/potion-run/paykit/commit/bb2a8b6)
  - Send a hold's properties once &nbsp;-&nbsp; by **nafees nazik** [<samp>(40bf0)</samp>](https://github.com/potion-run/paykit/commit/40bf02e)
  - Give every run of a changes stream its own cursor &nbsp;-&nbsp; by **nafees nazik** [<samp>(0fdb9)</samp>](https://github.com/potion-run/paykit/commit/0fdb9f6)
  - Judge a migration failure by its root cause &nbsp;-&nbsp; by **nafees nazik** [<samp>(afd2e)</samp>](https://github.com/potion-run/paykit/commit/afd2e8c)
  - Name the columns MySQL reserves &nbsp;-&nbsp; by **nafees nazik** [<samp>(f95a3)</samp>](https://github.com/potion-run/paykit/commit/f95a315)
- **paykit-admin**:
  - Keep an unknown tier change retryable &nbsp;-&nbsp; by **nafees nazik** [<samp>(96344)</samp>](https://github.com/potion-run/paykit/commit/96344e6)
  - Follow the provider and proration changes on main &nbsp;-&nbsp; by **nafees nazik** [<samp>(22e3b)</samp>](https://github.com/potion-run/paykit/commit/22e3bd4)
  - Carry credit terms through a tier change &nbsp;-&nbsp; by **nafees nazik** [<samp>(57ec4)</samp>](https://github.com/potion-run/paykit/commit/57ec498)
  - Boot the console from client-safe entries &nbsp;-&nbsp; by **nafees nazik** [<samp>(f9a81)</samp>](https://github.com/potion-run/paykit/commit/f9a81db)
- **paykit-polar**:
  - Converge the meter, and stop guessing the vendor's formats &nbsp;-&nbsp; by **nafees nazik** [<samp>(361fa)</samp>](https://github.com/potion-run/paykit/commit/361fa91)
  - Never adopt an older generation over a newer price &nbsp;-&nbsp; by **nafees nazik** [<samp>(151c7)</samp>](https://github.com/potion-run/paykit/commit/151c7ab)
  - Send the seat price as seat_tiers &nbsp;-&nbsp; by **nafees nazik** [<samp>(6970f)</samp>](https://github.com/potion-run/paykit/commit/6970f37)
- **paykit-stripe**:
  - Keep a stage's prices apart by putting the stage in the lookup key &nbsp;-&nbsp; by **nafees nazik** [<samp>(e3dba)</samp>](https://github.com/potion-run/paykit/commit/e3dba94)
  - State the per-unit billing scheme explicitly &nbsp;-&nbsp; by **nafees nazik** [<samp>(ae223)</samp>](https://github.com/potion-run/paykit/commit/ae2236e)
  - Reconcile the metered price the lookup key names &nbsp;-&nbsp; by **nafees nazik** [<samp>(f568f)</samp>](https://github.com/potion-run/paykit/commit/f568f5c)
  - Expand price tiers when observing and asserting them &nbsp;-&nbsp; by **nafees nazik** [<samp>(93335)</samp>](https://github.com/potion-run/paykit/commit/93335dd)
- **paykit-stripe,paykit-polar**:
  - Plan replacements for immutable props and archived meters &nbsp;-&nbsp; by **nafees nazik** [<samp>(39ec9)</samp>](https://github.com/potion-run/paykit/commit/39ec979)
- **release**:
  - Publish every package and generate one migration at a time &nbsp;-&nbsp; by **nafees nazik** [<samp>(015d6)</samp>](https://github.com/potion-run/paykit/commit/015d60c)
  - Publish the packed tarball as a local path &nbsp;-&nbsp; by **nafees nazik** [<samp>(9d799)</samp>](https://github.com/potion-run/paykit/commit/9d79939)
  - Authenticate npm with the publish token &nbsp;-&nbsp; by **nafees nazik** [<samp>(66a1d)</samp>](https://github.com/potion-run/paykit/commit/66a1d86)
- **repo**:
  - Keep the agent skills directory so install can link it &nbsp;-&nbsp; by **nafees nazik** [<samp>(0f194)</samp>](https://github.com/potion-run/paykit/commit/0f194b8)
- **website**:
  - Resolve the @/ alias explicitly &nbsp;-&nbsp; by **nafees nazik** [<samp>(9f768)</samp>](https://github.com/potion-run/paykit/commit/9f768fb)
  - Track src/lib sources &nbsp;-&nbsp; by **nafees nazik** [<samp>(70345)</samp>](https://github.com/potion-run/paykit/commit/703451e)

### &nbsp;&nbsp;&nbsp;🏎 Performance

- **paykit**:
  - Batch a view's dedupe read and stop rewriting unchanged generations &nbsp;-&nbsp; by **nafees nazik** [<samp>(56450)</samp>](https://github.com/potion-run/paykit/commit/564506c)
  - Build each provider's payments once, not per money command &nbsp;-&nbsp; by **nafees nazik** [<samp>(a5fb4)</samp>](https://github.com/potion-run/paykit/commit/a5fb4c3)
  - Summarise the console overview in SQL and cache the doctor's codecs &nbsp;-&nbsp; by **nafees nazik** [<samp>(3ea05)</samp>](https://github.com/potion-run/paykit/commit/3ea05aa)
  - Bound a view store's per-key caches and stop re-parsing idle snapshots &nbsp;-&nbsp; by **nafees nazik** [<samp>(aea30)</samp>](https://github.com/potion-run/paykit/commit/aea30c7)
  - Backfill a view one key at a time and bound the outbox drain &nbsp;-&nbsp; by **nafees nazik** [<samp>(0be19)</samp>](https://github.com/potion-run/paykit/commit/0be1994)

##### &nbsp;&nbsp;&nbsp;&nbsp;[View changes on GitHub](https://github.com/potion-run/paykit/releases/tag/v0.1.1)

---

# Changelog

Release notes for the `@potion.run/*` packages, generated from the commit
history at release time (`node scripts/release/release-notes.ts`). One
version line: every section below shipped all four packages together.
