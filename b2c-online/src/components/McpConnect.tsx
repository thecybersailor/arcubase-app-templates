import { usePendingAction, LoadingRows } from "../feedback";
import { UserMenu } from "./UserMenu.js";
import { useEffect, useState } from "react";
import type { ServiceClient } from "@arcubase-packages/auth-service-ts";
import {
  Copy,
  Clock3,
  Database,
  PencilLine,
  Bot,
  ShieldCheck,
} from "lucide-react";
import { Button } from "./ui/button.js";
import { Card } from "./ui/card";
import { useI18n } from "../i18n";

type Client = { clientName: string; redirectUri: string };
type Grant = Client & {
  id: string;
  expiresAt: number;
  lastUsedAt: number | null;
};
type Props = {
  authClient: ServiceClient;
  member: string;
  shop?: string;
  role?: string;
};

export function McpConnect(props: Props) {
  const { t } = useI18n();
  if (window.top !== window.self)
    return <p role="alert">{t("Open MCP & Agents in a separate window.")}</p>;
  const request =
    location.pathname === "/mcp-connect"
      ? new URLSearchParams(location.search).get("request")
      : null;
  const user = props.authClient.getSession()?.user;
  if (!user) return <p role="alert">{t("Sign in again.")}</p>;
  return (
    <Connection
      key={JSON.stringify([user.id, request])}
      {...props}
      userId={user.id}
      request={request}
    />
  );
}

function Connection({
  authClient,
  member,
  shop,
  role,
  request,
  userId,
}: Props & { request: string | null; userId: string }) {
  const { t, locale } = useI18n();
  const base = import.meta.env.VITE_ARCUBASE_URL.replace(/\/+$/, "");
  const address = base + "/mcp";
  const [client, setClient] = useState<Client>();
  const [grants, setGrants] = useState<Grant[]>();
  const { busy, pending, begin, finish } = usePendingAction();
  const [error, setError] = useState("");
  const [manage, setManage] = useState(false);
  const [copied, setCopied] = useState("");

  async function post(body: Record<string, string>) {
    const token = await authClient.fetchToken({ forceRefreshToken: false });
    if (!token || authClient.getSession()?.user.id !== userId)
      throw new Error("Session changed");
    const response = await fetch(base + "/v1/mcp/consent", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      redirect: "error",
      referrerPolicy: "no-referrer",
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error("MCP consent request failed");
    return response.json();
  }

  useEffect(() => {
    if (request === null && !manage) return;
    let active = true;
    const load =
      request === null
        ? post({ action: "list" }).then(
            ({ grants }) => active && setGrants(grants),
          )
        : post({ action: "inspect", request }).then(
            (info) => active && setClient(info),
          );
    load.catch(() => {
      if (active)
        setError(
          request === null
            ? t("Could not load authorizations. Reload the page.")
            : t("Request verification failed. Reconnect from your MCP client."),
        );
    });
    return () => {
      active = false;
    };
  }, [request, userId, authClient, manage]);

  async function decide(action: "approve" | "deny") {
    if (!client || request === null || !begin(action)) return;
    try {
      const { redirectUri } = await post({ action, request });
      const expected = new URL(client.redirectUri);
      const target = new URL(redirectUri);
      const trustedProtocol =
        target.protocol === "https:" ||
        (target.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname));
      if (
        !trustedProtocol ||
        target.username ||
        target.password ||
        target.hash ||
        target.origin !== expected.origin ||
        target.pathname !== expected.pathname
      )
        throw new Error("Invalid callback");
      location.replace(target.href);
    } catch {
      setError(t("Authorization failed. Reconnect from your MCP client."));
      setClient(undefined);
      finish();
    }
  }

  async function revoke(id: string) {
    if (!begin(id)) return;
    setError("");
    try {
      await post({ action: "revoke", id });
      setGrants((items) => items?.filter((item) => item.id !== id));
    } catch {
      setError(t("Could not revoke access. Reload the page."));
    } finally {
      finish();
    }
  }

  async function copy(name: string, config: string) {
    if (!begin(name)) return;
    setError("");
    try {
      await navigator.clipboard.writeText(config);
      setCopied(name);
    } catch {
      setError(t("Select and copy the configuration manually."));
    } finally {
      finish();
    }
  }

  if (request !== null) {
    return (
      <main
        data-testid="mcp-consent"
        className="[--ws-edge:#e7e5e4] flex min-h-dvh flex-col items-center bg-stone-100 px-4 py-6 text-sm text-stone-900 sm:py-10"
      >
        <div className="self-end">
          <UserMenu user={member} />
        </div>
        <div className="my-auto w-full max-w-xl [overflow-wrap:anywhere]">
          <div className="mb-5 text-center">
            <h1 className="text-2xl font-semibold tracking-tight">
              {t("MCP authorization request")}
            </h1>
            <p className="mt-2 text-stone-600">
              {t("Current account")}　{member} ·{" "}
              {t(role === "manager" ? "Store manager" : "Fulfillment staff")}
            </p>
          </div>
          {error && (
            <p role="alert" className="text-center text-destructive">
              {error}
            </p>
          )}
          {!client && !error && <LoadingRows label={t("Verifying request…")} />}
          {client && (
            <Card className="block gap-0 p-5 sm:p-7">
              <div className="flex items-center gap-4">
                <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-violet-50 text-violet-600">
                  <Bot size={24} />
                </span>
                <div>
                  <h2 className="text-base font-semibold sm:text-lg">
                    <bdi>{client.clientName}</bdi>{" "}
                    {t("requests access to {shop}", {
                      shop: shop || t("Merchant workspace"),
                    })}
                  </h2>
                  <p className="mt-1 text-stone-500">
                    {t(
                      "The client supplies this name. Only approve a connection you initiated.",
                    )}
                  </p>
                </div>
              </div>
              <div className="my-6 space-y-5 border-y py-6">
                <div className="flex items-start gap-3">
                  <Database
                    className="mt-0.5 shrink-0 text-stone-500"
                    size={17}
                  />
                  <div>
                    <strong>{t("Read store data")}</strong>
                    <p className="mt-1 text-stone-500">
                      {t(
                        role === "manager"
                          ? "View products, orders, customers and financial records."
                          : "View products, inventory and orders assigned for fulfillment.",
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <PencilLine
                    className="mt-0.5 shrink-0 text-stone-500"
                    size={17}
                  />
                  <div>
                    <strong>{t("Act on your behalf")}</strong>
                    <p className="mt-1 text-stone-500">
                      {t(
                        role === "manager"
                          ? "Manage products, ship orders, issue refunds and manage staff permissions."
                          : "Ship orders and record tracking numbers.",
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Clock3
                    className="mt-0.5 shrink-0 text-stone-500"
                    size={17}
                  />
                  <div>
                    <strong>{t("Authorization period")}</strong>
                    <p className="mt-1 text-stone-500">
                      {t(
                        "Access expires with this sign-in. Revoke it anytime under MCP & Agents.",
                      )}
                    </p>
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2 text-xs text-stone-500">
                  <ShieldCheck size={16} />
                  {t("Access follows your current staff permissions")}
                </div>
                <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:justify-end">
                  <Button
                    data-testid="mcp-deny"
                    aria-busy={pending === "deny"}
                    className="min-w-0 px-2"
                    disabled={busy}
                    variant="outline"
                    onClick={() => decide("deny")}
                  >
                    {t("Deny access")}
                  </Button>
                  <Button
                    data-testid="mcp-approve"
                    aria-busy={pending === "approve"}
                    className="min-w-0 px-2 bg-neutral-900 text-white hover:bg-neutral-800"
                    disabled={busy}
                    onClick={() => decide("approve")}
                  >
                    {t("Allow access")}
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </div>
      </main>
    );
  }
  const server = "arcubase-b2c-online";
  const configs = [
    {
      name: "JSON",
      code: JSON.stringify(
        { mcpServers: { [server]: { type: "http", url: address } } },
        null,
        2,
      ),
    },
    {
      name: "TOML",
      code: `[mcp_servers.${server}]\nurl = ${JSON.stringify(address)}`,
    },
  ];
  return (
    <>
      <div className="page-title">
        <h1>{t("MCP & Agents")}</h1>
      </div>
      <article className="w-full max-w-3xl space-y-5 text-sm [overflow-wrap:anywhere]">
        {configs.map(({ name, code }) => (
          <section key={name} className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold">
                {t("{format} configuration", { format: name })}
              </h2>
              <Button
                data-testid={"mcp-copy-" + name}
                aria-busy={pending === name}
                disabled={busy}
                variant="outline"
                size="sm"
                onClick={() => copy(name, code)}
              >
                <Copy />
                {copied === name ? t("Copied") : t("Copy configuration")}
              </Button>
            </div>
            <pre className="overflow-x-auto rounded-xl bg-zinc-950 p-4 text-[13px] leading-6 text-sky-200 sm:p-5">
              <code>{code}</code>
            </pre>
          </section>
        ))}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <details onToggle={(event) => setManage(event.currentTarget.open)}>
          <summary className="mb-3 cursor-pointer font-medium">
            {t("Manage my authorizations")}
          </summary>
          {!grants && !error && <LoadingRows />}
          {grants && (
            <Card className="block gap-0 divide-y px-5">
              <h2 className="py-4 font-semibold">{t("Authorized clients")}</h2>
              {!grants.length && (
                <p className="py-5 text-muted-foreground">
                  暂无{t("Authorized clients")}
                </p>
              )}
              {grants.map((grant) => (
                <div
                  data-testid="mcp-grant"
                  key={grant.id}
                  className="flex flex-wrap items-center justify-between gap-4 py-4"
                >
                  <div className="min-w-0 space-y-1">
                    <strong>
                      <bdi>{grant.clientName}</bdi>
                    </strong>
                    <p className="text-muted-foreground">
                      {t("Expires")}　
                      {new Date(grant.expiresAt).toLocaleString(locale)}
                      <br />
                      {t("Last used")}　
                      {grant.lastUsedAt === null
                        ? t("Not yet used")
                        : new Date(grant.lastUsedAt).toLocaleString(locale)}
                    </p>
                  </div>
                  <Button
                    data-testid="mcp-revoke"
                    aria-busy={pending === grant.id}
                    variant="outline"
                    disabled={busy}
                    onClick={() => revoke(grant.id)}
                  >
                    {t("Revoke access")}
                  </Button>
                </div>
              ))}
            </Card>
          )}
        </details>
      </article>
    </>
  );
}
