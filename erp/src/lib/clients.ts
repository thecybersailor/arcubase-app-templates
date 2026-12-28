import { createServiceClient } from "@arcubase-packages/auth-service-ts";
import { ArcubaseReactClient } from "arcubase/react";

export function createClients(env: Record<string, string | undefined>) {
  const required = [
    "VITE_ARCUBASE_URL",
    "VITE_AUTH_ISSUER",
    "VITE_AUTH_CLIENT_ID",
  ];
  const missing = required.filter((name) => !env[name]?.trim());
  if (missing.length) return { missing };

  return {
    authClient: createServiceClient({
      issuer: env.VITE_AUTH_ISSUER!,
      clientId: env.VITE_AUTH_CLIENT_ID!,
    }),
    arcubaseClient: new ArcubaseReactClient(env.VITE_ARCUBASE_URL!, {
      expectAuth: true,
    }),
    methods: {
      password: env.VITE_AUTH_PASSWORD === "true",
      passkey: env.VITE_AUTH_PASSKEY === "true",
      wechat: env.VITE_AUTH_WECHAT === "true",
    },
  };
}

export type ErpClients = Extract<
  ReturnType<typeof createClients>,
  { methods: object }
>;
