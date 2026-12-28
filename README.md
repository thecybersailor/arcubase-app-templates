# Arcubase App Templates

Standalone application templates built on [Arcubase](https://github.com/thecybersailor/arcubase). Each template is an independent package with its own dependencies, backend, frontend and tests.

| Template | Package | Description |
| --- | --- | --- |
| [b2c-online](b2c-online/README.md) | `@arcubase-templates/b2c-online` | Retail backend and merchant workspace for catalog, orders, fulfillment, payments, wallets and returns. See its local library prerequisites. |
| [crm](crm/README.md) | `@arcubase-templates/crm` | CRM application composing the organization, permissions, workflow and tags components with Arcubase authentication. |
| [erp](erp/README.md) | `@arcubase-templates/erp` | Single-company purchasing, sales and warehouse application with approvals, partial receipts and deliveries, returns, transfers and stock counts. |
| [factory-mes](factory-mes/README.md) | `@arcubase-templates/factory-mes` | Single-factory production planning, work orders, machine stations, mobile reporting, stock and wages. |

## Getting started

Follow the [B2C Online setup](b2c-online/README.md#run-the-merchant-demo) for its local package dependencies. The other templates install from their own directories.

```sh
cd crm   # or cd erp, cd factory-mes
npm install
```

See the README in each template for local development, build and test commands.
