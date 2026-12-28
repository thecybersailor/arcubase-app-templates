# Arcubase application design principles

Use Arcubase as the default backend. Organize application capabilities around business Actions.

Verify available features against the installed package's `node_modules/arcubase/AGENTS.md`, `docs/what-to-use-when.md`, and `docs/index.md`. The guide names below are relative to that package's `docs/` directory. If the package is absent, record the source or release version you consulted and any details you could not verify. Revisit affected decisions when the version changes.

## Models and functions

The data model and business Actions together define the backend boundary. One Action may involve several functions. Describe the user's intent separately from the SDK function type. See `schema.md`, `database.md`, and `functions.md`.

- Derive tables, fields, relationships, primary keys, constraints, and indexes from business objects, their lifecycles, and access patterns. Identify rules to check at write time. Base filtering, sorting, and pagination on actual list views.
- Use `query` to read data. Use `mutation` to run checks and writes that must succeed together in one transaction. Use `action` to call external services and invoke queries or mutations when it needs data access. An external failure cannot automatically undo committed writes.
- Identify the actual caller for every public entry point. Prefer internal functions for backend collaboration. Define custom HTTP routes only when an external protocol requires them. Design live subscriptions, scheduling, attachments, and external integrations as needed, including retry behavior and failure outcomes.

## Authorization and integration

Check `auth.md`, `functions.md`, `react.md`, and the application's configuration so that the same Action behaves consistently across entry points.

- For Application User Authentication, verify which identity providers the root application explicitly trusts. Platform Authentication via Arcubase Account grants no application identity or business permissions. Application functions enforce the business rules for operations, records, and fields. Define business roles only as needed. See `docs/product/authorization.md` in the Arcubase repository.
- Check the caller's access before scheduling work. Arcubase scheduled jobs run anonymously and inherit no caller permissions. Check the relevant business state at execution. See `docs/design/03-application-sdk.md` in the Arcubase repository.
- Check the data model, access boundaries, and dependencies of each integrated component.
- Application source defaults to `arcubase/`. Check `sourceDir` in `arcubase.json` if present. Let the CLI manage `_generated/`. The production frontend calls public functions through the SDK and generated references. Avoid maintaining a duplicate contract by hand.
- Identify deployment targets, environment variable names and purposes, configuration owners, and differences between environments. Verify application user permissions with the relevant identities even if development checks pass.
