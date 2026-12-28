# Factory MES

A single-factory manufacturing execution system built on Arcubase. The [data model](arcubase/schema.ts) uses decimal strings for quantities and rates. The [backend](arcubase/mes.ts) resolves the signed-in member, checks permissions and handles retries by request ID.

The [audit writer](arcubase/lib/audit.ts) records source `factory-mes`. [Operation execution](arcubase/mes.ts) marks completed operations as `success` and denied or refused operations as `failed`.

## Interface language

On the sign-in screen, in the desktop and [mobile workspaces](src/App.tsx), and at the [shop floor kiosk](src/Kiosk.tsx), select the user icon to open the menu and [choose a language](src/components/UserMenu.tsx). The menu indicates the current language.

In the desktop sidebar and the mobile workspace, the [inbox bell and unread count](src/components/InboxButton.tsx) appear next to the account at the bottom left. In the mobile workspace, the user menu also opens **My reports** and offers **Sign out**. If the desktop sidebar is hidden, open the navigation menu first.

The app saves the choice in this browser under `arcubase.factory-mes.locale`. With no saved preference, a Chinese browser locale selects Simplified Chinese. Other locales select English.

The [interface labels](src/locales/app.ts) and [MCP authorization messages](src/locales/mcp.ts) change without a page reload. Names, notes and other business data keep their original text.

## Run a local factory

Use Node.js 24, Chrome and a fresh Arcubase Local instance. Run these commands from the template directory and leave the backend running.

The [package manifest](package.json) selects the `latest` tag for Arcubase libraries and components from the [public npm registry](.npmrc). Install the [locked versions](package-lock.json) in the template directory.

```sh
npm ci
npm run dev:backend
```

In a second terminal, set `MES_TLS_CERT` and `MES_TLS_KEY` to the paths of a certificate for the current Tailscale IP and its private key. Export a unique temporary `MES_PASSWORD` (8–128 UTF-8 bytes) for demo users. Keep secrets outside the repository and out of browser variables.

```sh
export VITE_ARCUBASE_URL=$(node -p "require('./.arcubase/local/dev.json').url")
export VITE_AUTH_ISSUER="$VITE_ARCUBASE_URL/local-auth"
export VITE_AUTH_CLIENT_ID=local VITE_AUTH_PASSWORD=true
export MES_URL="https://$(tailscale ip -4):5197"
npx arcubase variables set OIDC_ISSUER "$VITE_AUTH_ISSUER" --dev
npx arcubase variables set OIDC_CLIENT_ID local --dev
npx arcubase dev --once
node test/e2e/local.mjs
npm run dev -- --port 5197 --strictPort
```

The [setup script](test/e2e/local.mjs) registers the exact frontend origin and creates missing demo accounts. [Demo data](arcubase/demo.ts) includes nine active identities plus an inactive member and an unbound login for access checks. Sign in as `admin` for setup or `operator1` for production. Open the HTTPS origin on the backend host because the browser contacts Arcubase Local over loopback. Allow local network access in Chrome. [Vite](vite.config.ts) listens on all interfaces, so restrict access to trusted networks.

## Production workflow

1. Configure [processes](src/Extras.tsx) at `/master/processes`. Set the reporting ratio, piece or hourly rates, eligible workers, defect reasons, work instructions and data fields. Text, decimal, single-choice and date/time fields can be required. An inspection flag records intent only. Quality inspections are entered separately.
2. Build a [routing](src/RouteEditor.tsx) from ordered processes. Create a [work order](src/Orders.tsx) directly or release a [production plan](arcubase/lib/planning.ts) calculated from sales demand. Order creation copies the steps and resolves product-specific rates before process defaults. Reporting checks the current worker eligibility in addition to the saved operation settings. See [work orders](arcubase/lib/workOrders.ts) and [validation](arcubase/lib/process.ts).
3. Release the order and assign the work or leave it available for pickup. [Print a traveler](src/Print.tsx) with order and operation QR codes using `@arcubase-packages/print`.
4. On a shared touchscreen, sign in with the operator account at `/kiosk`. Choose the physical machine once per browser. Scan an operation code with a keyboard scanner followed by Enter. Claim the task if needed, start work, enter accepted and defective quantities, record any required measurements and submit. The [station](src/Kiosk.tsx) uses `@arcubase-packages/kiosk-react` and returns focus to the scanner after acceptance. If the result is uncertain, verify the pending submission before continuing. The [mobile flow](src/Tasks.tsx) starts at `/m/scan`.
5. Review [postings and wages](arcubase/lib/production.ts) and monitor machine utilization. Stock movements depend on [material settings](arcubase/lib/materials.ts). For [work order imports](src/Orders.tsx), select a CSV or XLSX file up to 10 MB, choose the header and map the order number, product code and planned quantity. Each submission creates 1–100 orders in one transaction. Products need a default route. It has no device telemetry, camera scanner, native mini-program or external ERP integration.
6. In [inventory posting](src/Secondary.tsx) at `/inventory/post`, select sales outbound, an outstanding line on a confirmed or in-production order, the warehouse and the shipment quantity. The line determines the product. [Posting](arcubase/lib/materials.ts) checks remaining demand and available stock, links the stock line to the sales line and updates delivered quantity in one transaction. The order closes after every line is delivered. Subsequent [MRP runs](arcubase/lib/planning.ts) use only outstanding quantities.

## Verification

Run checks locally. The order and station browser tests write demo records and require the running isolated factory, the same MES_URL and MES_PASSWORD, and installed Chrome.

```sh
npm run codegen
npm run build:backend
npm run typecheck
npm run format:check
npm test
npm run build
npm run test:e2e
node test/e2e/station.mjs
node test/e2e/controls-check.mjs
node test/e2e/screens.mjs
```

[Order journey](test/e2e/journey.mjs) covers sales demand through mobile reporting and stock reconciliation. [Station journey](test/e2e/station.mjs) creates a restricted process with a required measurement, saves a routing, downloads a traveler and reports at a fixed machine. [Control checks](test/e2e/controls-check.mjs) exercise keyboard focus, nested dialogs, machine selection, the full-screen date picker and mobile menus. Run the two write journeys sequentially because both update the same stock balances. Local artifacts stay under `.local-artifacts/`.

## Connect an MCP client

The [application HTTP router](arcubase/http.ts) mounts the business MCP endpoint. Set the backend variable `MCP_APP_ORIGIN` to the trusted frontend origin (scheme, host and non-default port, without a path or trailing slash). Use HTTPS for both origins outside loopback. Serve [the connection page](src/components/McpConnect.tsx) at `/mcp-connect` and preserve its query string when serving the frontend entry point.

Open **MCP与智能体** for [JSON and TOML configuration examples](src/components/McpConnect.tsx). Merge the matching entry into your client configuration, preserving existing servers. Only approve connections you initiated with a trusted client. Access follows the current member’s business permissions and expires with the login credential. Use **MCP与智能体 → 管理我的授权 → 撤销授权** to revoke access.

### Work orders and tasks

Use the [MES functions](arcubase/mes.ts) with the same account as the workspace. Both queries return `null` without read access. See the [authorization and retry tests](test/mcp.test.ts).

- `mes.searchWorkOrders` accepts an optional case-insensitive work order number fragment (`number`), `status` (`notStarted`, `running`, `finished`, or `cancelled`) and `overdue`. For example, `{"status":"running","overdue":true}` returns visible running orders past their planned end time, with production quantities.
- `mes.myTasks` with `{}` returns unfinished operations assigned to the current member on open orders. Use `{"claimable":true}` for unassigned tasks the member can claim.
- `mes.claimTask` takes an `operationId` from the claimable list and a unique `requestId`. It runs the [existing assignment checks](arcubase/lib/workOrders.ts) and shares the audit trail and request receipts with `mes.execute`. Retry the same operation with the same request ID. The result contains the operation `id` on success or an `error` on refusal.
