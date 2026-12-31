# Channel Ordering (`@arcubase-templates/channel-ordering`)

A multi-level channel ordering and inventory ledger application built on Arcubase.

## Overview

Channel Ordering models a three-tier distribution flow—upstream suppliers, regional distributors, and downstream retail stores—with real-time inventory balances, same-transaction ledger entries, time-windowed ordering events, stock counts, and distributor sell-through analytics.

- **Parties & Configurable Zones**: Manage suppliers, distributors, and retail stores. Each party owns warehouses and locations tagged by configurable operational zones (`storage`, `picking`, `display`).
- **Products & Dual Pricing**: Maintain products and SKUs with wholesale price, suggested retail price, and minimum order quantity.
- **Channel Ordering Lifecycle**: Downstream stores submit orders to an upstream distributor. The distributor confirms and reserves stock, ships out of its warehouse, and the store confirms receipt into its own stock. Cancellations before shipment release reserved stock and event quotas.
- **Ordering Events**: Configure time-windowed ordering events with promotional pricing and optional per-SKU quantity limits enforced atomically on order submission.
- **Store Retail Sales**: Record consumer-facing retail sales directly from store stock. Payments are explicitly recorded as staff-confirmed external payments (cash, external QR, card, or bank transfer) with a receipt reference.
- **Stock Counts & Discrepancies**: Record physical counts against book balances and post discrepancies to update balances and write adjustment ledger entries in the same transaction.
- **Same-Transaction Inventory Ledger & Idempotency**: Every stock-changing action writes `balances` and `ledgerEntries` atomically and is protected by `@arcubase-packages/idempotency` using client-supplied `requestId` keys.
- **Distributor Analytics**: Aggregate current distributor and store inventory, upstream supplier purchases, downstream channel orders, store retail sell-through, SKU rankings, and store comparisons by time window.
- **Business MCP**: Mounts Arcubase MCP (`/mcp`) with per-user OAuth consent and grant management (`/mcp-connect`).

## Arcubase Packages

| Instance | Package | Responsibility |
| --- | --- | --- |
| `organization` | `@arcubase-packages/organization` | Active members and identity bindings |
| `permissions` | `@arcubase-packages/permissions` | Roles (`distributor_admin`, `warehouse_staff`, `store_manager`) and permission checks |
| `idempotency` | `@arcubase-packages/idempotency` | Request receipts, safe retries, and payload conflict detection |
| `auditlog` | `@arcubase-packages/auditlog` | Action and refusal audit records under source `channel-ordering` |

## Quick Start

Requires Node.js 22.16+ or 24+.

```bash
npm install
npm run codegen
npm run dev:backend
```

In another terminal, configure local auth environment variables, deploy once, seed demo data, and start the Vite frontend:

```bash
# Set OIDC_ISSUER and OIDC_CLIENT_ID from your Arcubase Local / Auth settings
npx arcubase variables set OIDC_ISSUER "<issuer>" --dev
npx arcubase variables set OIDC_CLIENT_ID "<client-id>" --dev
npx arcubase dev --once

# Copy .env.example to .env.local and fill VITE_ARCUBASE_URL, VITE_AUTH_ISSUER, VITE_AUTH_CLIENT_ID
cp .env.example .env.local
npm run dev
```

## Verification Commands

```bash
npm run typecheck
npm test
npm run build
npm run build:backend
```

## Interface Language

Use the user menu at the bottom left of the sidebar (or top right of the sign-in screen) to switch between Simplified Chinese and English without reloading. Preference is stored in `arcubase.channel-ordering.locale`.

## Directory Layout

- `arcubase/`: Schema, business queries/mutations, same-transaction ledger helpers, auth/permissions, and MCP HTTP router.
- `src/`: React, TypeScript, Tailwind CSS, and shadcn/ui admin workspace covering analytics, channel orders, ordering events, retail sales, supplier purchases, inventory balances, stock counts, inventory ledger, products, parties, settings, and MCP authorization.
- `test/`: Isolated transaction harness (`test/harness.ts`) and unit tests (`test/channel.test.ts`) covering order lifecycles, idempotency, event quotas, stock counts, permissions, and analytics.
