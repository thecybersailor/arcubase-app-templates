import type { AuthConfig } from "arcubase/server";
import { env } from "./_generated/server.js";

/**
 * OIDC 身份提供方配置：
 * - domain 与前端 VITE_AUTH_ISSUER 保持一致（末尾不加 /auth/v1）
 * - applicationID 与前端 VITE_AUTH_CLIENT_ID 保持一致（匹配令牌 aud）
 * 在本机或云端发布前，需为对应环境配置 OIDC_ISSUER 与 OIDC_CLIENT_ID。
 */
export default {
  providers: [
    {
      domain: env.OIDC_ISSUER,
      applicationID: env.OIDC_CLIENT_ID,
    },
  ],
} satisfies AuthConfig;
