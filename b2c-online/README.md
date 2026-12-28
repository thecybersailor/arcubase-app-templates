# @arcubase-templates/b2c-online

A single-store retail backend and a React merchant workspace. The application owns [35 Arcubase tables](arcubase/schema.ts). It imports retail models with `import type` from `@arcubase-packages/ecommerce-shared` and runs its [business workflows](arcubase/lib/commerce) with `@arcubase-packages/middleware`. The customer storefront is a separate client. This template provides the [customer API](arcubase/storefront.ts).

## Run the merchant demo

Use Node.js 24. The [package manifest](package.json) references two local libraries. Place the `arcubase-packages` and `arcubase-app-templates` repositories side by side. From `arcubase-app-templates/b2c-online`, run the following commands.

```sh
for lib in middleware ecommerce-shared
do
  (cd "../../arcubase-packages/packages/libraries/$lib" && npm ci && npm test) || exit 1
done
npm ci --ignore-scripts
npm run dev
```

The project [npm configuration](.npmrc) installs packed copies of the libraries. After editing a library, rebuild it and reinstall the template dependencies. The type-only package needs its declaration files present before installation.

Leave all three connection settings in [.env.example](.env.example) empty to start the development demo. Open the network address reported by Vite. The **Local demo** label identifies the in-memory store. It uses [sample data](test/demo.ts) and invokes the application handlers in a [test harness](test/harness.ts). Anyone who can reach this development server can edit that sample store. Use a trusted network and restart Vite to reset it. The demo endpoint is absent from the production build.

1. Open **Products** to add a product and its first SKU. Add locations and adjust available quantities under **Inventory**. A stock edit cannot reduce on-hand inventory below the quantity already committed.
2. Open **Orders**, select a ready order and enter its carrier, waybill and shipment quantities. A second shipment can finish a partially shipped order.
3. Open **Returns**, approve a request, then enter the number of resellable units for each line on receipt. Open the order to refund eligible items. Receipt and refund are separate decisions.
4. Open **Finance** to reconcile pending manual payments, top-ups or refunds. Confirm the actual provider result and receipt ID before marking success. No money moves through an external network in the demo.
5. Open **Customers** to inspect wallet entries, freeze funds or release a manual hold. **Support** separates customer-visible replies from internal notes. Search by order number, SKU, customer or page name.

Navigation follows the [Shopify admin sections](https://help.shopify.com/en/manual/shopify-admin/shopify-admin-overview). The [order chart](src/components/ecommerce-chart1.tsx) adapts Shadcn UI Kit's `ecommerce-chart1` to actual order data. [components.json](components.json) references `REGISTRY_TOKEN` for adding registry items. Supply it only in the shell used to fetch components. Existing components build without a registry token.

## Connect an Arcubase application

Start `npm run dev:backend` and keep the local instance running. In a second terminal, use the issuer and client ID shown by the application's Auth settings. For Arcubase Local, the issuer is the backend URL followed by `/local-auth` and the client ID is `local`.

```sh
export VITE_ARCUBASE_URL=$(node -p "require('./.arcubase/local/dev.json').url")
export VITE_AUTH_ISSUER="$VITE_ARCUBASE_URL/local-auth"
export VITE_AUTH_CLIENT_ID=local
export VITE_AUTH_PASSWORD=true
npx arcubase variables set OIDC_ISSUER "$VITE_AUTH_ISSUER" --dev
npx arcubase variables set OIDC_CLIENT_ID "$VITE_AUTH_CLIENT_ID" --dev
npx arcubase dev --once
```

Create the manager's application user and register the exact frontend origin with the identity provider. Use a secure browser context with Web Locks and BroadcastChannel. The [frontend](src/main.tsx) and [backend](arcubase/auth.config.ts) must use matching identity settings. Restart Vite after changing its environment. Set only the authentication methods enabled by your provider.

For a fresh local store, use the Arcubase development operator once. Replace the identity with the verified token identifier, including the issuer and subject. The identity is independent of the user's contact email.

```sh
npx arcubase run --dev admin:initialize '{"name":"Example Store","currency":"USD","identity":"ISSUER|SUBJECT"}'
```

For a hosted deployment set the private backend variable `INITIAL_MANAGER_ID` to the initial manager's exact token identifier. Call `api.admin.initializeHosted` as that authenticated user with `{name, currency}`. It verifies the identity before invoking an internal mutation. Remove the variable after initialization. Both entry points reject an already initialized database. Use [admin.setStaff](arcubase/admin.ts) as a manager to grant or revoke `manager` and `fulfillment` roles. Storefront registration never grants staff access.

## Checkout and fulfillment

The [customer functions](arcubase/storefront.ts) accept either a signed-in customer or a guest credential for the original cart. Use a fresh, cryptographically random 32-byte value encoded as unpadded base64url for a guest cart. Keep the token private and pass it on subsequent cart and order operations. The database stores only its digest.

- Call `storefront.register` for a signed-in customer, then `createCart`, `setLine` and `quote`. Pass the returned confirmation and cart version to `checkout` with the address, contact email and a stable checkout key. Reconfirm changes in price or quantity. A cart converts only once.
- Call `payments.pay` with the order ID, wallet contribution in minor units and a stable request key. Use zero wallet funds for a guest. `payments.topUp` starts an independent wallet deposit. Only confirmed receipts credit the wallet or open fulfillment tasks.
- The [application](arcubase/storefront.ts) schedules an unpaid order check after 30 minutes. An unresolved charge keeps its reservation until resolved. The [shipping logic](arcubase/lib/fulfillment.ts) deducts on-hand and committed units for each actual shipment.
- Use `storefront.order` to retrieve the shipment lines, then `requestReturn` for a specific shipment. Use `openTicket` and `ticket` for customer support. Server-side [refund settlement](arcubase/lib/funds.ts) tracks both the original merchandise allowance and each payment source.

Amounts are integers in currency minor units. The supplied merchant forms use two decimal places. Use a single two-decimal currency. The checkout requires a positive total, one discount code at most and independent inventory per SKU. The [admin snapshot](arcubase/admin.ts) reads whole collections and is intended for small catalogs and order volumes. Introduce indexed paging and aggregate reporting before using a large store.

## Customize the application

| Change | Entry point |
| --- | --- |
| Register a price calculator or checkout, fulfillment and cancellation middleware | [Extension registry](arcubase/extensions/registry.ts) |
| Add an external payment gateway | [Gateway adapters](arcubase/extensions/gateways.ts) and [payment actions](arcubase/payments.ts) |
| Register a tracking provider | [Tracking adapters](arcubase/extensions/tracking.ts) and [scheduled tracking](arcubase/tracking.ts) |
| Bind a typed service action to authorized wallet or order operations | [Service operations](arcubase/lib/funds.ts) and [public entry points](arcubase/service.ts) |

The defaults use manual reconciliation and manual waybill recording. No external gateway, tracking credentials or public webhook routes are included. For external payments, provide charge, refund, lookup and verified notification handling. Resolve the provider from the configured route and pass the raw notice to the internal action. Do not accept payment status from a buyer. Use `payments.lookup` for pending external operations. Retry a failed refund allocation only after its original attempt has definitively failed. Tracking adapters register a shipment and poll for events until delivery.

## Verification

```sh
npm run codegen
npm run typecheck
npm test
npm run build:backend
npm run build
npm run test:e2e
```

Run the [Chrome test](test/e2e/admin.mjs) with Chrome installed and the three client connection settings unset. It starts an isolated demo server. The [transaction tests](test/journey.test.ts) cover a two-location order with a wallet and a second payment source, two separate returns, rounding and idempotency. The [model checks](test/models.types.ts) check the application schema against the shared declarations.

For a real database check, use a separate disposable copy with a fresh Arcubase Local instance and the two OIDC variables configured as above. Before adding any users, run `npm run test:local`. The [local test](test/e2e/local.mjs) creates test identities, initializes the store and writes test orders. It checks authorization, simultaneous checkout, competing payment references and shipment visibility. It refuses non-local targets and instances with existing users.
