import assert from "node:assert/strict";
import { test } from "node:test";
import { createClients } from "../src/lib/clients.ts";

const env = {
  VITE_ARCUBASE_URL: "https://backend.example.org",
  VITE_AUTH_ISSUER: "https://auth.example.org/staff",
  VITE_AUTH_CLIENT_ID: "erp",
};

test("ERP requires each endpoint and client ID before creating either client", () => {
  for (const name of Object.keys(env)) {
    assert.deepEqual(createClients({ ...env, [name]: " " }), {
      missing: [name],
    });
  }
  assert.deepEqual(createClients({}), { missing: Object.keys(env) });
});

test("ERP enables only explicitly selected methods", () => {
  const { authClient, methods } = createClients({
    ...env,
    VITE_AUTH_PASSWORD: "true",
    VITE_AUTH_PASSKEY: "false",
    VITE_AUTH_WECHAT: "true",
  });
  assert.equal(authClient.issuer, env.VITE_AUTH_ISSUER);
  assert.equal(authClient.clientId, env.VITE_AUTH_CLIENT_ID);
  assert.deepEqual(methods, { password: true, passkey: false, wechat: true });
  assert.deepEqual(createClients(env).methods, {
    password: false,
    passkey: false,
    wechat: false,
  });
});
