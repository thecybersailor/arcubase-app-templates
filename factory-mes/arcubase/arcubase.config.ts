import { defineApp } from "arcubase/server";
import organization from "@arcubase-packages/organization/arcubase.config.js";
import permissions from "@arcubase-packages/permissions/arcubase.config.js";
import idempotency from "@arcubase-packages/idempotency/arcubase.config.js";
import auditlog from "@arcubase-packages/auditlog/arcubase.config.js";
import workflow from "@arcubase-packages/workflow/arcubase.config.js";
import inbox from "@arcubase-packages/inbox/arcubase.config.js";

import batchTasks from "@arcubase-packages/batch-tasks/arcubase.config.js";
const app = defineApp();
app.use(organization, { name: "organization" });
app.use(permissions, { name: "permissions" });
app.use(idempotency, { name: "idempotency" });
app.use(auditlog, { name: "auditlog" });
app.use(workflow, { name: "reportApproval" });
app.use(workflow, { name: "planApproval" });
app.use(inbox, { name: "inbox" });
app.use(batchTasks, { name: "batchTasks" });
export default app;
