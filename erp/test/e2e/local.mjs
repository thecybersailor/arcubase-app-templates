import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const usernames = [
  "warehouse",
  "buyer",
  "manager",
  "sales",
  "sales2",
  "inactive",
  "unbound",
];

function localBackend() {
  const targets = JSON.parse(readFileSync(".arcubase/remotes.json", "utf8"));
  const target = targets.find((item) => item.selected);
  const dev = JSON.parse(readFileSync(".arcubase/local/dev.json", "utf8"));
  const backend = process.env.ERP_BACKEND?.replace(/\/$/, "") ?? dev.url;
  if (
    !target?.local ||
    target.production ||
    target.url !== backend ||
    dev.url !== backend ||
    !/^http:\/\/127\.0\.0\.1:\d+$/.test(backend)
  ) {
    throw new Error(
      "ERP_BACKEND must match the selected Arcubase Local dev instance.",
    );
  }
  return backend;
}

async function manage(backend, method, path = "", body) {
  const endpoint = "/v1/admin/local-auth" + path;
  const response = await fetch(backend + endpoint, {
    method,
    redirect: "error",
    headers: {
      "x-arcubase-console": "1",
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`${method} ${endpoint} failed (HTTP ${response.status}).`);
  }
  return response.json();
}

async function main() {
  const { ERP_PASSWORD: password, ...env } = process.env;
  const size = Buffer.byteLength(password ?? "");
  if (size < 8 || size > 128) {
    throw new Error(
      "Set ERP_PASSWORD to a strong temporary password (8–128 UTF-8 bytes).",
    );
  }
  const frontend = URL.parse(env.ERP_URL);
  if (
    !frontend ||
    !["http:", "https:"].includes(frontend.protocol) ||
    frontend.username ||
    frontend.password
  ) {
    throw new Error("Set ERP_URL to the ERP frontend URL.");
  }
  const backend = localBackend();
  const { issuer, clientId, users } = await manage(backend, "GET");
  if (issuer !== backend + "/local-auth" || clientId !== "local") {
    throw new Error("Unexpected Arcubase Local issuer or client ID.");
  }
  console.log(`OIDC_ISSUER=${issuer}\nOIDC_CLIENT_ID=${clientId}`);
  if (users.some((user) => !usernames.includes(user.username))) {
    throw new Error(
      "Use an isolated instance without unrelated Arcubase Local users.",
    );
  }

  await manage(backend, "PUT", "", {
    origin: frontend.origin,
    redirectUri: "",
  });
  const identities = {};
  for (const username of usernames) {
    const user =
      users.find((item) => item.username === username) ??
      (await manage(backend, "POST", "/users", { username, password }));
    if (user.username !== username || !user.id) {
      throw new Error(`Invalid Arcubase Local user for ${username}.`);
    }
    if (username !== "unbound") identities[username] = `${issuer}|${user.id}`;
  }

  if (localBackend() !== backend) {
    throw new Error("Arcubase Local target changed.");
  }
  const seed = spawnSync(
    "npx",
    ["arcubase", "run", "--dev", "demo:seed", JSON.stringify({ identities })],
    { env, stdio: "ignore" },
  );
  if (seed.status !== 0) {
    throw new Error(
      "demo:seed failed. Check the selected local deployment and Arcubase logs.",
    );
  }
  console.log("demo:seed completed with six identities, excluding unbound.");
}

await main();
