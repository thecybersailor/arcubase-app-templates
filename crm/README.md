# @arcubase-templates/crm

[CRM configuration](arcubase/arcubase.config.ts) mounts one instance of each of four Arcubase backend components. The [CRM schema](arcubase/schema.ts) contains only business tables. CRM stores references to other instances as strings and uses generated component references for server calls.

| Instance | Responsibility | CRM caller |
| --- | --- | --- |
| `organization` | Departments, members, identity bindings and reporting lines | [Session](arcubase/session.ts) |
| `permissions` | Roles, grants and data scopes | [Authorization](arcubase/lib/authz.ts) |
| `transferWorkflow` | Transfer snapshots and pending tasks | [Transfers](arcubase/transfers.ts) |
| `tags` | Independent `leads` and `customers` tag systems in one installation | [Leads](arcubase/leads.ts), [customers](arcubase/customers.ts), [settings](arcubase/settings.ts) |

To enforce CRM access rules, [authorization](arcubase/lib/authz.ts) resolves the signed-in OpenID Connect identity, checks active membership and expands permission scopes through organization queries. Component calls receive explicit business identifiers. The [workflow handlers](arcubase/lib/transferWorkflow.ts) run in the CRM mutation so that owner changes, transfer locks and notes share the transaction with the workflow writes.

To limit nested calls, [initialization](arcubase/lib/helpers.ts) sends each role's default grants with `createRole`. The [session query](arcubase/session.ts) checks all CRM permission names with one `checkMany` call and pairs results with the requested names in order. [Business operations](arcubase/lib/authz.ts) independently check the required permission.

To avoid one component call per row, [lead](arcubase/leads.ts), [customer](arcubase/customers.ts) and [pool](arcubase/pool.ts) lists request tags with `getMany` after checking access and applying the other filters. Lists and detail pages show tags in the order assigned to each record. The [settings dictionaries](arcubase/settings.ts) list available names alphabetically within each system. The [member picker](arcubase/settings.ts) loads members, departments and assignments in batches. It uses the primary department if present, then the first assignment by sort order and department ID.

## Install dependencies

The [package manifest](package.json) selects the `latest` tag for Arcubase libraries and components from the [public npm registry](.npmrc). Install the [locked versions](package-lock.json) in the template directory.

```sh
npm ci
```

## Interface language

On the sign-in screen and in the workspace, select the user icon to open the menu and [choose a language](src/components/UserMenu.tsx). The menu indicates the current language. In the workspace, look at the bottom left of the sidebar. If the sidebar is hidden, open the navigation menu first.

The app saves the choice in this browser under `arcubase.crm.locale`. With no saved preference, a Chinese browser locale selects Simplified Chinese. Other locales select English.

The [interface labels](src/locales/app.ts) and [MCP authorization messages](src/locales/mcp.ts) change without a page reload. Names, notes and other business data keep their original text.

## CRM workspace behavior

- [Customer lists and details](arcubase/customers.ts) count and show linked sales records within the same read scope as [lead details](arcubase/leads.ts). Unassigned records also require pool access. A primary contact requires a nonblank name.
- [Creation and conversion](src/components/Modals.tsx) start new sales records with blank amount and source fields. A blank amount counts as zero. Conversion with `customerMode: "none"` keeps any existing customer link.
- [Direct transfers](arcubase/transfers.ts) and [approved transfers](arcubase/lib/transferWorkflow.ts) can include the original owner's open leads and opportunities linked to the customer. Records awaiting their own transfer approval are excluded.
- [My tasks](src/pages/ActivitiesPage.tsx) selects the signed-in assignee. [Pool assignment](src/pages/PoolPage.tsx) lists active members within the caller's assignment scope. [Settings](src/pages/SettingsPage.tsx) displays sales stages and default probabilities as read-only.

## Directory Layout

The template separates application code from the test harness.

- `arcubase/`: Arcubase backend schema, `auth.config.ts`, authorization scope engine, transfer workflow, and 10 business function modules
- `src/`: React 19 + TypeScript + Tailwind CSS v4 frontend (`/login`, 8 primary pages, detail drawers, and modals)
- `test/`: in-memory CRM and component databases, identity switching and integration tests

## Environment and Application User Authentication

The CRM [sign-in page](src/components/AuthGate.tsx) uses Arcubase Auth for Application User Authentication. A developer’s Platform Authentication session with Arcubase Account does not sign them in to CRM. Install the versions in [package.json](package.json) with `npm install` from this template directory. [Frontend client configuration](src/lib/clients.ts) and [backend identity verification](arcubase/auth.config.ts) must use the same issuer and client ID.

To check recovery with the [shared CRM clients](src/lib/clients.ts), reload the page and open another tab after sign-in. Arcubase Auth restores the same login from browser `localStorage` by default. Same-origin scripts can read the stored credentials. Confirm that signing out clears private data in both tabs. [CRM membership](arcubase/lib/authz.ts) uses `tokenIdentifier` regardless of whether `profile` grants access to a username. See `node_modules/arcubase/docs/auth-service.md`.

1. Start Arcubase Local with `npm run dev:backend`. In the current application's Local Console, open **身份服务** and create a username and password. Use a username without `@`. Under **设置 → 身份认证**, register the exact frontend origin used by the browser. Leave the callback blank for password sign-in. See `node_modules/arcubase/docs/auth-service.md`.
2. Copy [.env.example](.env.example) to `.env`. Set the frontend values below. Replace `<port>` and the example port `8123` with the actual Arcubase Local port.

   | Frontend variable | Arcubase Local value | Backend variable |
   | --- | --- | --- |
   | `VITE_ARCUBASE_URL` | `http://127.0.0.1:<port>` | — |
   | `VITE_AUTH_ISSUER` | `http://127.0.0.1:<port>/local-auth` | `OIDC_ISSUER` |
   | `VITE_AUTH_CLIENT_ID` | `local` | `OIDC_CLIENT_ID` |

   Keep `npm run dev:backend` running. In a second terminal in this template directory, set the matching backend variables on Arcubase Local with `--dev`. Pass only public values because shell history can record command arguments. See `node_modules/arcubase/docs/auth-service.md`.

   ```sh
   npx arcubase variables set OIDC_ISSUER http://127.0.0.1:8123/local-auth --dev
   npx arcubase variables set OIDC_CLIENT_ID local --dev
   ```

   If missing variables blocked deployment, run `npx arcubase dev --once` after setting both values.

3. Keep `VITE_AUTH_PASSWORD=true`. Start the frontend with `npm run dev -- --host 0.0.0.0` on the development machine. Missing frontend values are listed before either client starts. Sign in and finish onboarding on an empty database to create the first CRM administrator.

To deploy the same CRM code to Cloud, set the Cloud backend URL, the HTTPS Arcubase Auth Cloud issuer and the registered public client ID. Set both matching variables in the target backend environment and register the frontend origin with Arcubase Auth Cloud. Use an account from that instance. The [login page](src/components/AuthGate.tsx) offers only the methods both requested by the frontend and enabled by Arcubase Auth. Set `VITE_AUTH_PASSKEY=true` or `VITE_AUTH_WECHAT=true` to request additional methods. Only the exact value `true` enables a method. Restart the development frontend or rebuild after changes. If no selected method is available, the form reports that no sign-in methods are available.

For a separate local fixture database, `npx arcubase run --dev demo:seed` creates sample departments, roles and leads. It creates CRM members, so first-administrator onboarding requires a fresh database. See [session.ts](arcubase/session.ts).

To keep sample writes local, [demo:seed](arcubase/demo.ts) accepts only the development runner identity (`mode: "anonymous"`, `actor: "admin"`). The CRM role `crm_admin` cannot seed data. CRM roles and data scopes are application rules defined in [constants.ts](arcubase/lib/constants.ts) and enforced by [authz.ts](arcubase/lib/authz.ts).

## Repository verification

Run the [verification scripts](package.json) in order so that the backend build regenerates the application bindings before TypeScript checks them. The [test harness](test/harness.ts) invokes the installed component functions with separate in-memory stores and simulates transaction rollback. The [tests](test/crm.test.ts) exercise role and scope checks, transfer decisions, rollback and independent tag assignments without a running Arcubase Local server or an OpenID Connect provider.

```bash
npm run build:backend
npm run typecheck
npm test
npm run build
```

## Connect an MCP client

The [application HTTP router](arcubase/http.ts) mounts the business MCP endpoint. Set the backend variable `MCP_APP_ORIGIN` to the trusted frontend origin (scheme, host and non-default port, without a path or trailing slash). Use HTTPS for both origins outside loopback. Serve [the connection page](src/components/McpConnect.tsx) at `/mcp-connect` and preserve its query string when serving the frontend entry point.

Open **MCP与智能体** for [JSON and TOML configuration examples](src/components/McpConnect.tsx). Merge the matching entry into your client configuration, preserving existing servers. Only approve connections you initiated with a trusted client. Access follows the current member’s business permissions and expires with the login credential. Use **MCP与智能体 → 管理我的授权 → 撤销授权** to revoke access.
