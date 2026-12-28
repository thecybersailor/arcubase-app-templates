import { defineApp } from "arcubase/server";
import organization from "@arcubase-packages/organization/arcubase.config.js";
import permissions from "@arcubase-packages/permissions/arcubase.config.js";
import tags from "@arcubase-packages/tags/arcubase.config.js";
import workflow from "@arcubase-packages/workflow/arcubase.config.js";

const app = defineApp();
app.use(organization, { name: "organization" });
app.use(permissions, { name: "permissions" });
app.use(workflow, { name: "transferWorkflow" });
app.use(tags, { name: "leadTags" });
app.use(tags, { name: "customerTags" });

export default app;
