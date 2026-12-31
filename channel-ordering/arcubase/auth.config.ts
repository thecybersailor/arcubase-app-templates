import type { AuthConfig } from "arcubase/server";
import { env } from "./_generated/server.js";

export default {
  providers: [
    {
      domain: env.OIDC_ISSUER,
      applicationID: env.OIDC_CLIENT_ID,
    },
  ],
} satisfies AuthConfig;
