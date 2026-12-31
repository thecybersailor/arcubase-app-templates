import { defineApp } from "arcubase/server";
import organization from "@arcubase-packages/organization/arcubase.config.js";
import permissions from "@arcubase-packages/permissions/arcubase.config.js";
import tags from "@arcubase-packages/tags/arcubase.config.js";
import workflow from "@arcubase-packages/workflow/arcubase.config.js";
import inbox from "@arcubase-packages/inbox/arcubase.config.js";
import credits from "@arcubase-packages/credits/arcubase.config.js";

const app = defineApp();
app.use(organization, { name: "organization" });
app.use(permissions, { name: "permissions" });
app.use(workflow, { name: "reviewWorkflow" });
app.use(tags, { name: "tags" });
app.use(inbox, { name: "inbox" });
app.use(credits, { name: "credits" });

export default app;
