# Arcubase App Templates

Standalone application templates built on [Arcubase](https://github.com/thecybersailor/arcubase). Each template is an independent package with its own dependencies, backend, frontend and tests.

| Template | Package | Description |
| --- | --- | --- |
| [b2c-online](b2c-online/README.md) | `@arcubase-templates/b2c-online` | Retail backend and merchant workspace for catalog, orders, fulfillment, payments, wallets and returns. |
| [chamber-association](chamber-association/README.md) | `@arcubase-templates/chamber-association` | Chamber and association member service platform with real-name members, supply and demand matching, networking, help requests, activities, and points. |
| [channel-ordering](channel-ordering/README.md) | `@arcubase-templates/channel-ordering` | Multi-level channel ordering and inventory ledger application for suppliers, distributors, and retail stores. |
| [crm](crm/README.md) | `@arcubase-templates/crm` | CRM application composing the organization, permissions, workflow and tags components with Arcubase authentication. |
| [erp](erp/README.md) | `@arcubase-templates/erp` | Single-company purchasing, sales and warehouse application with approvals, partial receipts and deliveries, returns, transfers and stock counts. |
| [factory-mes](factory-mes/README.md) | `@arcubase-templates/factory-mes` | Single-factory production planning, work orders, machine stations, mobile reporting, stock and wages. |

## Getting started

Each template uses the public npm registry for `@arcubase-packages/*` dependencies. The manifests request `latest` and each lockfile records the exact versions for reproducible installs. Run `npm ci` in the template directory. To refresh these dependencies, run `npm update` with their package names and verify the updated lockfile before committing.

Follow the instructions for [B2C Online](b2c-online/README.md#run-the-merchant-demo), [Chamber Association](chamber-association/README.md#install-dependencies), [Channel Ordering](channel-ordering/README.md#quick-start), [CRM](crm/README.md#install-dependencies), [ERP](erp/README.md#local-demo) or [Factory MES](factory-mes/README.md#run-a-local-factory).
