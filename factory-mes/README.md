# Factory MES

A single-factory manufacturing execution system built on Arcubase. The [data model](arcubase/schema.ts) uses decimal strings for quantities and rates. The [backend](arcubase/mes.ts) resolves the signed-in member, checks permissions and handles retries by request ID.

## Run a local factory

Use Node.js 24, Chrome and a fresh Arcubase Local instance. Run these commands from the template directory and leave the backend running.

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
