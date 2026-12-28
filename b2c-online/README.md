# @arcubase-templates/b2c-online

A single-store retail backend with two React clients, a [merchant workspace](src/main.tsx) and a [Next.js customer storefront](storefront/src/app/layout.tsx). The application owns the [retail tables](arcubase/schema.ts). Each [mounted Arcubase component](arcubase/arcubase.config.ts) owns its own tables. It imports retail models with `import type` from `@arcubase-packages/ecommerce-shared` and runs its [business workflows](arcubase/lib/commerce) with `@arcubase-packages/middleware`. Both clients use the same store. The storefront calls the [customer API](arcubase/storefront.ts) and [payment functions](arcubase/payments.ts).

## Run the merchant demo

Use Node.js 24. The [package manifest](package.json) selects the `latest` tag for Arcubase libraries and components from the [public npm registry](.npmrc). Run these commands in the template directory to install the [locked versions](package-lock.json).

```sh
npm ci --ignore-scripts
npm run dev
```

Leave all three connection settings in [.env.example](.env.example) empty to start the development demo. Open the network address reported by Vite. The **Local demo** label identifies the in-memory store. It uses [sample data](test/demo.ts) and invokes the application handlers in a [test harness](test/harness.ts). Anyone who can reach this development server can edit that sample store. Use a trusted network and restart Vite to reset it. The demo endpoint is absent from the production build.

1. Open **Products** to add a product and its first SKU. Add locations and adjust available quantities under **Inventory**. A stock edit cannot reduce on-hand inventory below the quantity already committed.
2. Open **Orders**, select a ready order and enter its carrier, waybill and shipment quantities. A second shipment can finish a partially shipped order.
3. Open **Returns**, approve a request, then enter the number of resellable units for each line on receipt. Open the order to refund eligible items. Receipt and refund are separate decisions.
4. Open **Finance** to reconcile pending manual payments, top-ups or refunds. Confirm the actual provider result and receipt ID before marking success. No money moves through an external network in the demo.
5. Open **Customers** to inspect wallet entries, freeze funds or release a manual hold. **Support** separates customer-visible replies from internal notes. Search by order number, SKU, customer or page name.

Navigation follows the [Shopify admin sections](https://help.shopify.com/en/manual/shopify-admin/shopify-admin-overview). The [order chart](src/components/ecommerce-chart1.tsx) adapts Shadcn UI Kit's `ecommerce-chart1` to actual order data. [components.json](components.json) references `REGISTRY_TOKEN` for adding registry items. Supply it only in the shell used to fetch components. Existing components build without a registry token.

## Merchant pages

On the sign-in screen and in the workspace, select the user icon to open the menu and [choose a language](src/components/UserMenu.tsx). The menu indicates the current language. In the workspace, look at the bottom left of the sidebar. If the sidebar is hidden, open the navigation menu first.

The interface starts in Simplified Chinese for Chinese browser locales and English otherwise. A manual choice is saved for this browser origin when local storage is available. Switching languages preserves the page, filters and product drafts. Dates and monetary amounts follow the interface language. The shop currency, product and customer data, time zone and decimal input format stay the same. Unknown external errors retain their original message. See the [language checks](test/e2e/locales.mjs).

Use the [workspace sidebar](src/Workspace.tsx) or press **Ctrl+K** or **Cmd+K** to search. The [navigation helpers](src/navigation.ts) keep record IDs, list search, filters and sort order in the URL fragment. Copy a record link or open it in a new tab. **Back** returns to the originating page, or to the parent list for a direct visit. A link still requires an authorized staff session.

| Page | How to use it |
| --- | --- |
| [Products](src/Catalog.tsx) | Each row represents one product. Search for a SKU to open the matching variant. Use the status views, sortable columns and checkboxes to narrow either product or order results. |
| [Product editor](src/ProductEditor.tsx) | Open `#Products/new` to create a product or `#Products/<productId>?variant=<variantId>` to select a variant. The variant parameter is optional. Managers can save a [variant matrix](src/productMatrix.ts), category parameters, media, translations, [pricing and fulfillment rules](src/VariantFields.tsx), recommendations and channel settings. Existing stock adjustments have their own action. |
| [Orders](src/Orders.tsx) | Open `#Orders/<orderId>` for the order lines, fulfillment, shipping address and timeline. Managers can also review payment and refund details. Follow a product link to its current variant. Existing orders retain their checkout amounts. |
| [Collections and discounts](src/CatalogPages.tsx) | Open a record to inspect its products or related orders. Creation has its own page. Edit membership, ordering and publication in a collection. Change the rule or disable a discount without changing placed orders. |
| [Content](src/SharedContent.tsx) | Maintain titles, Markdown and translations. A product can reference an entry as its size guide, a detail section or a guarantee. Edits apply to every reference. Unlink all products before deletion. |
| [Settings](src/Settings.tsx) | Manage staff roles and access, edit locations and set their fulfillment priority. |
| [Support](src/People.tsx) | Close or reopen a ticket, add an internal note, or link a reply to an authorized [service action](src/ServiceActions.tsx). Only public messages and customer-facing notes appear in the storefront. |

The [product mutation](arcubase/admin.ts) accepts only manager edits. The editor submits a product and its variant definitions together. Two edits to the same field can still overwrite one another. The [navigation tests](test/e2e/navigation.mjs) cover direct links, refresh, history, search and responsive inventory rows.

### Merchant controls

The workspace uses the local [shadcn/ui components](src/components/ui) with the [New York configuration](components.json). [Shared merchant controls](src/ui.tsx) compose them into searchable tables, status views, collapsible forms and dialogs. [Theme tokens](src/index.css) set focus contrast, typography and spacing. Keep record navigation as real links to preserve copying and opening in another tab.

- Pair a [field label](https://shadcnuikit.com/components/field/1) with a unique control ID. Use [NativeSelect](https://shadcnuikit.com/components/native-select/1) for simple options. Translate the visible labels and keep form values unchanged.
- [Checkboxes](https://shadcnuikit.com/components/checkbox/1) use checked state, including partial selection for the table header. The [table](https://shadcnuikit.com/components/table/1) preserves row keys and translated column labels for narrow screens.
- [Dialogs](https://shadcnuikit.com/components/dialog/1) keep focus inside the open task. Use Close or Escape to dismiss one. The [unsaved changes prompt](src/navigation.ts) lets staff keep editing or discard edits before leaving the page. Refreshing or closing the browser uses its own confirmation when available.

The [merchant workflow tests](test/e2e/admin.mjs) exercise form submission, keyboard navigation, dialog focus, selection and draft recovery. The [shadcn/ui license](LICENSE.shadcn-ui) accompanies the local sources.

## Merchant operations

The [staff checks](arcubase/lib/access.ts) and [merchant snapshot](arcubase/admin.ts) apply to the whole store. Managers handle payments, imports, staff access, integrations and audit history. Fulfillment staff work with eligible orders and shipments. Their order views exclude payment amounts, member spend, loyalty benefits and coupon identifiers. Use labels that are safe to share with the people handling the order.

- Open [Tags](src/Tags.tsx) to manage the separate product, order, customer and support ticket dictionaries. Every [tag operation](arcubase/labels.ts) requires an explicit system. Enter one name at a time, press Enter and use the arrow to move it earlier. Renaming keeps assignment order. Deleting a name removes it from every linked record in that system. Select orders or products to add, remove or replace tags in bulk.
- The [staff inbox](src/MerchantInbox.tsx) beside the bottom-left user menu opens the source record and marks only your copy as read. [Notifications](arcubase/notifications.ts) cover paid orders ready for fulfillment and new support tickets. Only managers receive ticket notifications. The inbox shows up to 50 unread messages or the 50 most recent when none remain unread.
- Open [Audit log](src/Audit.tsx) to search the latest 100 entries for stock adjustments, staff access and service actions. A pending refund and its final outcome share a request ID. The initiator and the manager who reconciles or voids the refund may differ. [Wallet operations](arcubase/lib/funds.ts) post reservations, captures, refunds and releases to credits and check the resulting balance and holds against the retail wallet in the same transaction. Use bigint amounts in minor units.
- [Print](src/Print.tsx) previews and downloads PDFs. Sales orders show amounts to managers. Pick lists use quantities ready at the selected location. Packing slips use the actual shipment. Both warehouse documents omit amounts. Product labels use 60 × 40 mm stock and Code 128. The [renderer](src/lib/printPdf.ts) draws text as images for CJK support. PDF text cannot be selected. Missing barcodes are reported and skipped. Non-ASCII codes are rejected.

### Import files

Open [Imports](src/Imports.tsx), choose CSV or XLSX, map columns, review and confirm. Files may contain 1–100 data rows and be up to 10 MiB. The [import handlers](arcubase/imports.ts) accept these fields. No import accepts a price.

| Import | Columns | Result |
| --- | --- | --- |
| Products | `sku`, `title`, optional `description` | Creates a draft. Enter a selling price in the product editor before activation. |
| Inventory | `sku`, `location`, `onHand` | Uses the location code and checks the previewed quantity again before writing. Cannot reduce stock below committed units. |
| Orders | `externalId`, `sku`, `quantity`, `email`, `recipient`, `phone`, `countryCode`, `city`, `line1` | Group lines by external ID, one row per SKU and identical customer details. Uses the current store quote and normal stock reservations. A manager reconciles the pending manual payment before shipping. |

Each group commits independently. A failed order leaves no partial reservation. A successful external ID cannot create a second order. Keep the page open to process the batch. Reopen Imports to resume or cancel unfinished work. Review a retry before confirming it. Cancellation preserves committed groups. History includes all unfinished batches and the latest 20 terminal batches.

### Integrations and delivery

Set private [backend variables](arcubase/arcubase.config.ts) only for the channels you use. The default store sends no email or webhook. Keep credentials out of client settings.

| Channel | Setup and behavior |
| --- | --- |
| [Order API](arcubase/http.ts) | In **Integrations**, create a key and save its single disclosure. Send it as `X-Store-Key` to `GET /integrations/orders`. Returns up to 50 recent order summaries without customer details. Rotation and revocation invalidate the previous key immediately. |
| [Tracking webhook](test/e2e/integrations.mjs) | Set `TRACKING_WEBHOOK_SECRET` and POST JSON to `/webhooks/tracking`. Send Unix seconds as `webhook-timestamp` and `v1=` followed by the hex HMAC-SHA256 of timestamp, a period and the exact request body as `webhook-signature`. The linked test shows the full payload. Repeating an accepted event returns 204. Reusing its ID with different content returns 409. Pickup orders cannot receive shipment events. |
| [Outbound webhooks](arcubase/integrations.ts) | Set `WEBHOOK_CALLBACK_URLS` to comma-separated approved HTTPS URLs without query strings. A manager creates a disabled subscription, saves its secret and enables it. Events are `order.created`, `shipment.created` and `refund.succeeded`. The [signed delivery](arcubase/lib/integrationDelivery.ts) includes event type, event ID and record ID. Deduplicate by event ID. Review exhausted deliveries under Integrations before retrying. |
| [Email](arcubase/mail.ts) | Configure `MAIL_FROM` and `RESEND_API_KEY`. Managers preview and confirm each shipment, settled refund or public staff reply. Generated messages use English. Reply bodies retain the author's language. Each preview authorizes one attempt. If acceptance is uncertain, check Resend before previewing and sending again. Internal notes cannot be sent. |
| [Tracking queue](arcubase/tracking.ts) | Register an automatic tracking adapter before running batch checks. Manual waybills stay manual. Inspect the queue and retry an archived job after addressing its failure. |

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

### Product uploads

The [upload functions](arcubase/admin.ts) use the public `media` bucket with reference counting under `products/`. Only upload files intended for public access. For a fresh Arcubase Local instance, verify the selected target and create the bucket with the following configuration.

```sh
npx arcubase storage bucket save media --provider local --visibility public --lifecycle '{"default":{"type":"manual"},"rules":[{"prefix":"products/","type":"reference","gracePeriodSeconds":86400}]}'
```

The [demo uploader](src/lib/productUpload.ts) accepts images up to 390,000 bytes. Use a media URL for larger files in the demo. The connected uploader accepts PNG, JPEG, WebP, GIF, MP4 and WebM. The [channel feed and revision-checked acknowledgements](arcubase/admin.ts) require a separate integration for each external storefront.

## Customer storefront

Install dependencies as described in [Run the merchant demo](#run-the-merchant-demo), then [connect and initialize an Arcubase application](#connect-an-arcubase-application). The [storefront client](storefront/src/session.ts) requires a running backend. The merchant's in-memory demo is separate. In the connected merchant workspace, activate a product and variant, add stock at an active location and publish any collections you want to display. The [catalog query](arcubase/storefront.ts) reports available quantities after subtracting committed and backordered units. [Bundle availability](arcubase/lib/offer.ts) counts complete sets per location.

### hibi sample store

The [merchant demo](test/demo.ts) uses the [hibi catalog](test/hibi.ts) and 14 example orders. The [45 generated WebP images](public/hibi/) include one image per color variant, three banners and the account background. The Next.js storefront serves these assets from [its public directory](storefront/public).

To load the same catalog into a dedicated Arcubase application, initialize the store with `name` set to `hibi` and `currency` set to `CNY`. Set `ARCUBASE_URL` to the application's HTTPS or loopback endpoint and `ARCUBASE_MERCHANT_TOKEN` to a manager's access token in the shell. Keep the token out of browser configuration and source control. Run the [importer](scripts/import-hibi.mjs) with Node.js 24 from `b2c-online`.

```sh
node scripts/import-hibi.mjs
```

The [import checks](test/hibi.test.ts) require an empty catalog, location list, collection list, discount list and order list. The importer writes two locations, 16 products, 41 variants with inventory, four collections, the membership program and four promotions. It performs separate merchant operations. An interrupted import can leave a partially populated store. Customers and orders in a connected store come from actual registration and checkout.

### Storefront backend coverage

| Customer experience | Behavior and implementation | Conditions |
| --- | --- | --- |
| Home and collections | Managers [upload and schedule banners](src/Banners.tsx) with product or collection links. The [catalog](storefront/src/Catalog.tsx) uses active banners in display order. | [Visibility](arcubase/experience.ts) starts at the configured start time and ends at the end time. When none qualify the template uses its built-in slides. |
| Cart and checkout | [Buy now](storefront/src/session.ts) creates a separate cart for the selected variant in this tab. The regular bag remains available. [Buy again](arcubase/orders.ts) validates all lines together against current prices, stock and delivery choices. | Guests can check out. Reordering requires the signed-in order owner. |
| Shipping and discounts | Managers configure [shipping, tiers and offers](src/Benefits.tsx). Customers can claim coupons, receive issued coupons and view redemption status. | One code per order. [Eligibility](arcubase/lib/benefits.ts) is checked again at checkout. A first-order code requires a signed-in customer with no other non-cancelled order. |
| Customer profile | [Profile and address management](storefront/src/Account.tsx) includes avatar removal, default address selection and saved addresses. The [account query](arcubase/storefront.ts) shows a phone number only when the identity provider verifies it. | Authentication and phone verification belong to the configured identity provider. Shipping phone numbers do not verify identity. |
| Membership and activity | [Members](storefront/src/Benefits.tsx) see their tier, points ledger and coupons. [History](arcubase/experience.ts) stores each viewed product once per customer, with individual removal and clearing. | Membership requires a configured program. The storefront records visits for signed-in customers. |
| Orders and receipt | [Order cards](arcubase/lib/aftercare.ts) include items and queues for payment, dispatch, receipt, review, completion and cancellation. Customers confirm each shipment. | A split order may appear in more than one queue. [Automatic confirmation](arcubase/lib/fulfillment.ts) applies to future shipments only. The [manager setting](arcubase/orders.ts) accepts 0 to 365 days. Zero disables the timer. Pickup is confirmed at handover. |
| Reviews and invoicing | [Customers](storefront/src/Care.tsx) review eligible purchased items and request invoices using saved profiles. [Managers](src/Care.tsx) reply to reviews, review invoice applications and upload issued PDFs. | Reviews and photos are public. [Invoice access](arcubase/care.ts) is limited to the requesting customer and managers. Tax issuance takes place outside the store. |
| Returns and refunds | Customers [request a refund](arcubase/orders.ts) for the whole paid unshipped order or for eligible shipped quantities, or request a return on shipped items. They can attach a photo and withdraw a pending request. | [Manager review](src/Aftercare.tsx) and [payment settlement](arcubase/lib/funds.ts) enforce eligible amounts and original funding sources. |
| Support | [Conversations](arcubase/care.ts) support presale, product, order and aftercare questions, follow-ups, images and unread messages. | Customers see public replies. Internal notes stay in the [merchant workspace](src/People.tsx). Updates use polling. |
| Payments and wallet | [Payments](arcubase/payments.ts) support wallet funds, top-up requests, manual confirmation and deferred payment. | Automatic external settlement requires a configured [provider](arcubase/extensions/gateways.ts). The sample store has no live payment or carrier integration. |

The [hibi sample settings](test/hibi.ts) use CNY. Standard flat shipping costs ¥12 and is free from ¥399 in merchandise after the promotional discount, before points. Express shipping costs ¥25. The first eligible order gets 10% off with `HIBI10`. The three claimable coupons are `DAILY20` (¥20 off ¥150), `TABLE50` (¥50 off ¥399) and `MEMBER80` (¥80 off ¥699).

[Membership accounting](arcubase/lib/benefits.ts) uses net paid merchandise excluding shipping and tax. The sample tiers start at ¥0, ¥1,000 and ¥3,000. Receipt of all packages earns one point per whole yuan. Customers can redeem 100 points per yuan up to 20% of discounted merchandise, in whole yuan. Checkout reserves the coupon and debits redeemed points. Cancellation releases them. Settled refunds adjust spend, return redeemed points proportionally and reverse earned points up to the available balance. See the [accounting tests](test/benefits.test.ts).

[Customer attachments and invoice PDFs](arcubase/lib/attachments.ts) are limited to 390,000 bytes per file. Images must be JPEG, PNG or WebP. See the [account isolation tests](test/experience.test.ts) and [support, invoice and review tests](test/care.test.ts).

### Run locally

From `b2c-online`, copy [`storefront/.env.example`](storefront/.env.example) to `storefront/.env.local`. The storefront has its own settings. Use the same Arcubase application and identity provider as the merchant workspace.

| Variable | Value |
| --- | --- |
| `STOREFRONT_URL` | Required absolute public URL of the storefront, including scheme and any non-default port. The [Next.js server](storefront/src/server.ts) uses it for canonical links and Open Graph metadata. |
| `NEXT_PUBLIC_ARCUBASE_URL` | Arcubase backend URL reachable by shoppers' browsers. |
| `NEXT_PUBLIC_AUTH_ISSUER`, `NEXT_PUBLIC_AUTH_CLIENT_ID` | Issuer and client ID from the application's Auth settings for customer sign-in. |
| `ARCUBASE_URL` | Optional server-side address for the same Arcubase backend when Next.js uses a different network route. |

```sh
npm run dev:storefront
```

The [development server](package.json) uses port 5174. Register the exact storefront origin with the identity provider. [Customer sign-in](storefront/src/session.ts) requires both Auth values and a secure browser context. Use HTTPS for network access. Guests can shop without sign-in.

### Shopping and order management

- Browse published collections, search for products, select a variant, save favorites and adjust quantities or delivery options in the [shopping bag](storefront/src/main.tsx). Switch between English and Simplified Chinese in the storefront.
- At [checkout](storefront/src/Checkout.tsx), confirm your contact email and shipping address. Choose a delivery method, apply one eligible code and redeem available points if desired. Review shipping and the order total. Choose **Order now, pay later** to create an unpaid order without initiating payment. Guests use manual payment. Signed-in customers can use wallet funds for part or all of the total. The merchant confirms any manual payment in **Finance**.
- Open [My account](storefront/src/Account.tsx) to manage a customer profile, saved addresses, orders, wallet entries and top-up requests. From an order, review payment and shipment details, request a return for eligible shipped items or open a support ticket.
- To revisit a guest purchase, open **Orders & returns** in the same browser profile on the same storefront origin. The [guest order list](storefront/src/session.ts) stores access credentials in local storage. Anyone using that browser profile can access these orders. Clearing site data removes access. An order URL alone does not grant access.

### Build and deploy

```sh
npm run build:storefront
npm run preview:storefront
```

The [storefront scripts](package.json) build the Next.js application and start its [Node.js server](https://nextjs.org/docs/app/getting-started/deploying) on port 4174. Set production values before building and keep the server settings available at runtime. [Next.js bundles public values at build time](https://nextjs.org/docs/app/guides/environment-variables). Rebuild after changing them and keep secrets out of `NEXT_PUBLIC_*`.

Route the public storefront HTTPS origin to the Next.js server and register that origin for customer sign-in. Deploy the merchant workspace separately from `dist/`. Verify that the [home page](storefront/src/app/page.tsx), [collections](storefront/src/app/collections/%5Bhandle%5D/page.tsx) and [products](storefront/src/app/products/%5Bhandle%5D/page.tsx) return server-rendered HTML with canonical links to the public origin. Product pages include JSON-LD structured data. Check [`/sitemap.xml`](storefront/src/app/sitemap.ts) and [`/robots.txt`](storefront/src/app/robots.ts) on that origin. The [account and checkout routes](storefront/src/app/%5Bsection%5D/page.tsx) and [order details](storefront/src/app/orders/%5Bid%5D/page.tsx) use `noindex`.

## Merchant MCP

The [application HTTP router](arcubase/http.ts) mounts the business MCP endpoint at `/mcp`. Use an Arcubase backend with application MCP OAuth enabled. Set the backend variable `MCP_APP_ORIGIN` to the exact merchant frontend origin (scheme, host and non-default port, without a path or trailing slash). Serve the [standalone approval page](src/main.tsx) at `/mcp-connect?request=…` and preserve the request query string. Use HTTPS outside loopback.

With an active staff account, open **MCP & Agents** (**MCP与智能体**) at `/#MCP` in the [merchant sidebar](src/Workspace.tsx) to copy the matching [JSON or TOML entry](src/components/McpConnect.tsx) and manage your grants. The in-memory demo has no staff login or MCP endpoint. Approve only connections you initiated with a trusted client. Revoke an existing grant from the same page to stop access before the login credential expires.

Authenticated MCP clients can discover public functions of the root application, including the [customer API](arcubase/storefront.ts). Discovery confers no business permissions. After store initialization, each merchant function checks [current staff membership](arcubase/lib/access.ts) on the server. A manager can administer the store, including staff, payments and refunds. Fulfillment staff can read the [restricted operational snapshot](arcubase/admin.ts) and [ship orders](arcubase/lib/fulfillment.ts). The snapshot limits shipment lines and tracking history to visible fulfillment tasks. Customer registration grants no staff privileges. See the [role checks](test/journey.test.ts) and [shipment visibility tests](test/fulfillment.test.ts). Require client-side confirmation for high-impact changes such as refunds, manual payment reconciliation and staff access changes.

## Checkout and fulfillment

The [customer functions](arcubase/storefront.ts) accept either a signed-in customer or a guest credential for the original cart. Generate a fresh, cryptographically random guest credential with the [storefront helper](storefront/src/store.ts). The [server](arcubase/lib/access.ts) accepts 32 to 128 ASCII letters, digits, underscores or hyphens. Keep the token private and pass it on subsequent cart and order operations. The database stores only its digest.

- Call `storefront.register` for a signed-in customer, then `createCart`, `setLine` and `quote`. Pass the returned confirmation and cart version to `checkout` with the address, contact email and a stable checkout key. Reconfirm changes in price or quantity. A cart converts only once.
- Call `payments.pay` with the order ID, wallet contribution in minor units and a stable request key. Use zero wallet funds for a guest. `payments.topUp` starts an independent wallet deposit. Only confirmed receipts credit the wallet or open fulfillment tasks.
- The [application](arcubase/storefront.ts) schedules an unpaid order check after 30 minutes. An unresolved charge keeps its reservation until resolved. The [shipping logic](arcubase/lib/fulfillment.ts) deducts on-hand and committed units for each actual shipment. Submit a stable `requestKey` to `admin.ship` for each intended shipment. Within the same fulfillment order, a retry with the same carrier, tracking number and line quantities returns the first shipment ID even after the order closes. Reusing the key with different shipment details fails. The [receipt and inventory tests](test/fulfillment.test.ts) cover replay, conflicts and rollback.
- Use `storefront.order` to retrieve the shipment lines, then `requestReturn` for a specific shipment. Use `storefront.openTicket` and `storefront.ticket` for customer support and [care.sendMessage](arcubase/care.ts) for follow-ups. Server-side [refund settlement](arcubase/lib/funds.ts) tracks both the original merchandise allowance and each payment source.

Amounts are integers in currency minor units. The supplied merchant forms use two decimal places. Specify market prices explicitly in two-decimal currencies. There is no automatic currency conversion. Wallet payments use the wallet currency. The checkout requires a positive total and accepts one discount code. [Bundle components](arcubase/lib/offer.ts) share inventory with direct sales. The [admin snapshot](arcubase/admin.ts) reads whole collections and is intended for small catalogs and order volumes. Introduce indexed paging and aggregate reporting before using a large store.

## Customize the application

| Change | Entry point |
| --- | --- |
| Register a price calculator or checkout, fulfillment and cancellation middleware | [Extension registry](arcubase/extensions/registry.ts) |
| Add an external payment gateway | [Gateway adapters](arcubase/extensions/gateways.ts) and [payment actions](arcubase/payments.ts) |
| Register a tracking provider | [Tracking adapters](arcubase/extensions/tracking.ts) and [scheduled tracking](arcubase/tracking.ts) |
| Bind a typed service action to authorized wallet or order operations | [Service operations](arcubase/lib/funds.ts) and [public entry points](arcubase/service.ts) |

The defaults use manual reconciliation and manual waybill recording. Provide your own payment gateway and tracking credentials. The public tracking route does not handle payment notifications. For external payments, provide charge, refund, lookup and verified notification handling. Resolve the provider from the configured route and pass the raw notice to the internal action. Do not accept payment status from a buyer. Use `payments.lookup` for pending external operations. Retry a failed refund allocation only after its original attempt has definitively failed. Tracking adapters register a shipment and poll for events until delivery.

## Verification

```sh
npm run codegen
npm run typecheck
npm test
npm run build:backend
npm run build
npm run build:storefront
npm run test:e2e
```

Use `npm run test:merchant` for the merchant screens, including [printing](test/e2e/printing.mjs) and [operations](test/e2e/operations.mjs). Run the [merchant Chrome suite](test/e2e/admin.mjs) with Chrome installed and the three client connection settings unset. Each browser test starts its own demo server. Tests include [shared content](test/e2e/content.mjs), [variant editing](test/e2e/productEditor.mjs), [store administration](test/e2e/manage.mjs) and [customer service](test/e2e/service.mjs). The [transaction tests](test/journey.test.ts) cover a two-location order with a wallet and a second payment source, two separate returns, rounding and idempotency. The [model checks](test/models.types.ts) check the application schema against the shared declarations.

For a real database check, use a separate disposable copy with a fresh Arcubase Local instance and the two OIDC variables configured as above. Before adding any users, run `npm run test:local`. The [local test](test/e2e/local.mjs) creates test identities, initializes the store and writes test orders. It checks authorization, simultaneous checkout, competing payment references, concurrent shipment retries, stock deduction and shipment visibility. It refuses non-local targets and instances with existing users.

To test the [order API and signed tracking route](test/e2e/integrations.mjs), set the backend variable `TRACKING_WEBHOOK_SECRET` to `test-only-tracking` only in the disposable instance and run `B2C_TEST_INTEGRATIONS=1 npm run test:local`. The test does not call a live carrier or send email.

To exercise [merchant uploads](test/e2e/media.mjs), configure a fresh local media bucket as described above and run `B2C_TEST_MEDIA=1 npm run test:local` with Chrome installed. The test verifies that discarding an upload leaves zero references, saving and reloading a product retains one reference and removing the image releases it.

For the [merchant MCP browser journey](test/e2e/mcp.mjs), use a fresh disposable instance with business MCP OAuth support. Set the backend variable `MCP_APP_ORIGIN` to the loopback merchant frontend origin and start that frontend with the instance URL, its password sign-in issuer and client ID. Run `B2C_MCP_ORIGIN=http://127.0.0.1:55445 npm run test:local` using the same origin and port as the frontend. This runs the [local test](test/e2e/local.mjs) with Chrome authorization, customer denial, manager writes, fulfillment shipment replay, role changes, deactivation and token revocation. The test uses manual payment fixtures and does not contact an external payment gateway.

For the [customer storefront journey](test/e2e/storefront.mjs), start the storefront against the same fresh instance before running the local test. Pass its loopback origin in `B2C_STOREFRONT_ORIGIN` to `npm run test:local`. This also runs the [product detail checks](test/e2e/productDetail.mjs), including a shared guide edited after publication, variant links, image zoom, language fallback and quantity pricing.
