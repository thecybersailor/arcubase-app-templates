# Arcubase App Templates

Standalone application templates built on [Arcubase](https://github.com/thecybersailor/arcubase). Each template is an independent package with its own dependencies, backend, frontend and tests.

| Template | Package | Description |
| --- | --- | --- |
| [crm](crm/README.md) | `@arcubase-templates/crm` | CRM application composing the organization, permissions, workflow and tags components with Arcubase authentication. |
| [erp](erp/README.md) | `@arcubase-templates/erp` | Single-company purchasing, sales and warehouse application with approvals, partial receipts and deliveries, returns, transfers and stock counts. |
| [factory-mes](factory-mes/README.md) | `@arcubase-templates/factory-mes` | Single-factory production planning, work orders, machine stations, mobile reporting, stock and wages. |

## Getting started

Each template is installed and run from its own directory:

```sh
cd crm   # or cd erp, cd factory-mes
npm install
```

See the README in each template for local development, build and test commands.
