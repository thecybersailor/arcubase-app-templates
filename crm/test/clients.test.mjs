import assert from "node:assert/strict";
import { test } from "node:test";
import * as crm from "../src/lib/clients.ts";

const env = {
  VITE_ARCUBASE_URL: "https://backend.example.org",
  VITE_AUTH_ISSUER: "https://auth.example.org/staff",
  VITE_AUTH_CLIENT_ID: "crm",
};

test("CRM requires each endpoint and client ID before creating either client", () => {
  for (const name of Object.keys(env)) {
    assert.deepEqual(crm.createClients({ ...env, [name]: " " }), { missing: [name] });
  }
  assert.deepEqual(crm.createClients({}), { missing: Object.keys(env) });
});

test("CRM enables only explicitly selected methods", () => {
  const { authClient, methods } = crm.createClients({
    ...env, VITE_AUTH_PASSWORD: "true", VITE_AUTH_PASSKEY: "false", VITE_AUTH_WECHAT: "true",
  });
  assert.equal(authClient.issuer, env.VITE_AUTH_ISSUER);
  assert.equal(authClient.clientId, env.VITE_AUTH_CLIENT_ID);
  assert.deepEqual(methods, { password: true, passkey: false, wechat: true });
  assert.deepEqual(crm.createClients(env).methods, { password: false, passkey: false, wechat: false });
});
