# @arcubase-templates/erp

This single-company template connects purchasing, sales and warehouse operations. A quotation can be confirmed without stock. Reservations use available stock only. A completed movement debits its source and credits its destination, including supplier, customer and inventory adjustment locations. Order fulfillment comes from completed movements, not the original demand or the remaining backorders. See the [schema](arcubase/schema.ts), [posting rules](arcubase/lib/posting.ts) and [fulfillment calculation](arcubase/lib/fulfillment.ts).

The [Arcubase application](arcubase/arcubase.config.ts) installs five backend instances. Each instance owns its tables. ERP functions call the instances through [generated references](arcubase/_generated/api.ts).

| Instance | Responsibility | ERP caller |
| --- | --- | --- |
| `organization` | Active members and application identity bindings | [Authorization](arcubase/lib/authz.ts) |
| `permissions` | Roles, grants and sales ownership scope | [Authorization](arcubase/lib/authz.ts), [orders](arcubase/lib/orders.ts) |
| `purchaseWorkflow` | Purchase approval tasks and snapshots | [Approval workflow](arcubase/lib/purchaseWorkflow.ts) |
| `idempotency` | Request receipts and input checks on retry | [Submission](arcubase/lib/idempotency.ts), [lookup](arcubase/requests.ts) |
| `auditlog` | Access, refusal, posting and negative stock records with source `erp` and result `success` or `failed` | [Audit](arcubase/lib/audit.ts) |

## Interface language

On the sign-in screen and in the workspace, select the user icon to open the menu and [choose a language](src/components/UserMenu.tsx). The menu indicates the current language. In the workspace, look at the bottom left of the sidebar. If the sidebar is hidden, open the navigation menu first.

The app saves the choice in this browser under `arcubase.erp.locale`. With no saved preference, a Chinese browser locale selects Simplified Chinese. Other locales select English.

The [interface labels](src/locales/app.ts) and [MCP authorization messages](src/locales/mcp.ts) change without a page reload. Names, notes and other business data keep their original text.

## Directory Layout

- `arcubase/`: business functions, identity verification, transaction helpers and generated types.
- `src/`: React 19, TypeScript, Tailwind CSS and shadcn/ui. The seven [pages](src/pages) cover operations, purchases, sales, products, balances, counts and the movement ledger.
- `test/`: [isolated transaction harness](test/harness.ts), business and client tests, and [live checks](test/e2e) against Arcubase Local and Chrome.

## Application User Authentication

The [sign-in page](src/components/AuthGate.tsx) uses `@arcubase-packages/auth-react` and the [shared clients](src/lib/clients.ts) use `@arcubase-packages/auth-service-ts`. Signing in to the developer console does not grant ERP access. The [backend provider](arcubase/auth.config.ts) must trust the same issuer and public client ID as the browser. An active member with a matching token identity and the required grants is also necessary. Do not grant access by username.

Use [.env.example](.env.example) for public browser settings only. Enable only sign-in methods configured for the client. Use a secure browser context with local storage, Web Locks and BroadcastChannel. Same-origin scripts can access stored credentials; keep unrelated scripts off this origin. Signing out also clears the other tabs on this origin.

## Local Demo

Use Node.js 24 and a **fresh, isolated** working directory. In the first terminal, start the local development instance and leave it running. On first startup the provider needs the variables configured in the next step.

The [package manifest](package.json) selects the `latest` tag for Arcubase libraries and components from the [public npm registry](.npmrc). Install the [locked versions](package-lock.json) in the template directory.

```sh
npm ci
npm run dev:backend
```

In another terminal in this directory, confirm that the selected development target is the new local instance. Set `ERP_TLS_CERT` and `ERP_TLS_KEY` to the paths of a certificate and private key for the current Tailscale IP. Set `ERP_PASSWORD` in the shell environment to a unique temporary password (8–128 UTF-8 bytes). Never put it in a `VITE_` variable. The following setup uses Chrome on the same machine as Arcubase Local.

```sh
export VITE_ARCUBASE_URL=$(node -p "require('./.arcubase/local/dev.json').url")
export VITE_AUTH_ISSUER="$VITE_ARCUBASE_URL/local-auth"
export VITE_AUTH_CLIENT_ID=local VITE_AUTH_PASSWORD=true
export ERP_URL="https://$(tailscale ip -4):5189"
npx arcubase variables set OIDC_ISSUER "$VITE_AUTH_ISSUER" --dev
npx arcubase variables set OIDC_CLIENT_ID local --dev
npx arcubase dev --once
node test/e2e/local.mjs
npm run build
npm run preview -- --port 5189 --strictPort
```

The [local setup](test/e2e/local.mjs) registers the exact browser origin and creates seven test logins. [Demo initialization](arcubase/demo.ts) binds six identities and does not reset an existing company. Sign in as `warehouse`, `buyer`, `manager`, `sales` or `sales2`. Only the warehouse demo member has the extra product creation grant. `inactive` and `unbound` must not see business data. For hot reload, use `npm run dev -- --port 5189 --strictPort` instead of preview. Both [Vite modes](vite.config.ts) listen on all interfaces; restrict network access to trusted devices.

The [purchase confirmation rule](arcubase/purchase.ts) sends buyer orders of **CNY 5,000 or more** for approval by default. Managers can confirm directly. The [internal settings mutation](arcubase/settings.ts) checks the current company version and is not a browser action. For example, on a new local instance, after the live checks:

```sh
npx arcubase run --dev settings:setPurchaseThreshold '{"amount":"7000","expectedVersion":1,"requestId":"threshold-7000-1"}'
```

## Repository Verification

Run the [package scripts](package.json) from the template directory:

```sh
npm ls --depth=0
npm run codegen
npm run build:backend
npm run codegen
npm run format:check
npm run typecheck
npm test
npm run build
```

The second generation should not change `arcubase/_generated/`. The automated business tests use isolated stores, not the running development database. To verify the deployed functions and the built browser application, install Google Chrome and run `npm run test:e2e` in a third terminal with the same `ERP_URL` and `ERP_PASSWORD`. For an isolated local certificate only, set `ERP_LOCAL_HTTPS=1` to allow local network access and ignore certificate errors in the test browser. The [journey](test/e2e/journey.mjs), [access checks](test/e2e/access.mjs) and [concurrency checks](test/e2e/recovery.mjs) run in order. They require the original zero balances, write real records and save six screenshots in `/tmp/erp-delivery-shots/`. Use a new isolated instance for another run.

For a separate deployment, configure the target's application users, allowed origin, identity bindings, grants, company settings, warehouse and virtual locations, partners and workflow independently. Do not copy local test accounts or credentials. Build with the target application URL, not its console URL, and configure the web host to serve `index.html` on application routes.

## Connect an MCP client

The [application HTTP router](arcubase/http.ts) mounts the business MCP endpoint. Set the backend variable `MCP_APP_ORIGIN` to the trusted frontend origin (scheme, host and non-default port, without a path or trailing slash). Use HTTPS for both origins outside loopback. Serve [the connection page](src/components/McpConnect.tsx) at `/mcp-connect` and preserve its query string when serving the frontend entry point.

Open **MCP与智能体** for [JSON and TOML configuration examples](src/components/McpConnect.tsx). Merge the matching entry into your client configuration, preserving existing servers. Only approve connections you initiated with a trusted client. Access follows the current member’s business permissions and expires with the login credential. Use **MCP与智能体 → 管理我的授权 → 撤销授权** to revoke access.
