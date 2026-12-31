import type { AuthConfig } from "arcubase/server";
import { env } from "./_generated/server.js";

/**
 * OIDC identity provider settings.
 * Keep domain aligned with VITE_AUTH_ISSUER (no trailing /auth/v1).
 * Keep applicationID aligned with VITE_AUTH_CLIENT_ID (token aud).
 */
export default {
  providers: [
    {
      domain: env.OIDC_ISSUER,
      applicationID: env.OIDC_CLIENT_ID,
    },
  ],
} satisfies AuthConfig;
