import { UserMenu } from "./UserMenu.js";
import { useI18n } from "../i18n.js";
import { LoadingRows } from "./LoadingRows.js";
import { runExclusive } from "../lib/runExclusive.js";
import { useEffect, useRef, useState } from "react";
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
import { PageHeader, Panel } from "./workspace-layout.js";

type Client = { clientName: string; redirectUri: string };
type Grant = Client & {
  id: string;
  expiresAt: number;
  lastUsedAt: number | null;
};
type Props = { authClient: ServiceClient; member: string };

export function McpConnect(props: Props) {
  const { t } = useI18n();
  if (window.top !== window.self)
    return <p role="alert">{t("请在独立窗口中打开「MCP与智能体」页面。")}</p>;
  const request = new URLSearchParams(location.search).get("request");
  const user = props.authClient.getSession()?.user;
  if (!user) return <p role="alert">{t("请重新登录。")}</p>;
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
  request,
  userId,
}: Props & { request: string | null; userId: string }) {
  const { t, locale } = useI18n();
  const base = import.meta.env.VITE_ARCUBASE_URL.replace(/\/+$/, "");
  const address = base + "/mcp";
  const [client, setClient] = useState<Client>();
  const [grants, setGrants] = useState<Grant[]>();
  const lock = useRef(false);
  const [pending, setPending] = useState("");
  const busy = !!pending;
  const [redirecting, setRedirecting] = useState("");
  function run(key: string, action: () => Promise<void>) {
    return runExclusive(lock, async () => {
      setPending(key);
      setError("");
      try {
        await action();
      } finally {
        setPending("");
      }
    });
  }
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
    setError("");
    if (request === null) setGrants(undefined);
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
            ? "无法加载授权列表，请刷新页面重试。"
            : "无法核验授权请求，请从 MCP 客户端重新连接。",
        );
    });
    return () => {
      active = false;
    };
  }, [request, userId, authClient, manage]);

  async function decide(action: "approve" | "deny") {
    if (!client || request === null || redirecting) return;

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
      setRedirecting(action);
    } catch {
      setError("无法完成授权操作，请从 MCP 客户端重新连接。");
    }
  }

  async function revoke(id: string) {
    setError("");
    try {
      await post({ action: "revoke", id });
      setGrants((items) => items?.filter((item) => item.id !== id));
    } catch {
      setError("无法撤销授权，请刷新页面重试。");
    }
  }

  async function copy(name: string, config: string) {
    setCopied("");
    try {
      await navigator.clipboard.writeText(config);
      setCopied(name);
    } catch {
      setError("无法复制，请手动选中并复制配置。");
    }
  }

  const user = authClient.getSession()?.user;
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
              {t("MCP 授权请求")}
            </h1>
            <p className="mt-2 text-stone-600">
              {t("当前账号")} {member} ·{" "}
              {user?.username || user?.email || userId}
            </p>
          </div>
          {error && (
            <p role="alert" className="text-center text-destructive">
              {t(error)}
            </p>
          )}
          {!client && !error && (
            <LoadingRows detail label={t("正在核验授权请求…")} />
          )}
          {client && (
            <Panel className="p-4 sm:p-6">
              <div className="flex items-center gap-4">
                <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-violet-50 text-violet-600">
                  <Bot size={24} />
                </span>
                <div>
                  <h2 className="text-base font-semibold sm:text-lg">
                    <bdi>{client.clientName}</bdi> {t("请求访问「进销存系统」")}
                  </h2>
                  <p className="mt-1 text-stone-500">
                    {t("名称由客户端提供。请确认是你本人发起的连接。")}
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
                    <strong>{t("读取业务数据")}</strong>
                    <p className="mt-1 text-stone-500">
                      {t("可查看你有权访问的采购、销售订单和仓库作业记录。")}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <PencilLine
                    className="mt-0.5 shrink-0 text-stone-500"
                    size={17}
                  />
                  <div>
                    <strong>{t("以你的身份办理业务")}</strong>
                    <p className="mt-1 text-stone-500">
                      {t(
                        "可执行你有权进行的新增、修改和删除操作，仍须遵守应用审批规则。",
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
                    <strong>{t("授权期限")}</strong>
                    <p className="mt-1 text-stone-500">
                      {t(
                        "本次登录凭证到期后自动失效。你可以随时在「MCP与智能体」中撤销授权。",
                      )}
                    </p>
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2 text-xs text-stone-500">
                  <ShieldCheck size={16} />
                  {t("权限随你的岗位和数据范围变化")}
                </div>
                <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:justify-end max-sm:[&>button]:px-1 max-sm:[&>button]:gap-1 max-sm:[&>button]:whitespace-normal max-sm:[&>button]:h-auto max-sm:[&>button]:min-h-10">
                  <Button
                    data-testid="mcp-deny"
                    loading={(pending || redirecting) === "deny"}
                    className="rounded-full"
                    disabled={busy || !!redirecting}
                    variant="outline"
                    onClick={() => run("deny", () => decide("deny"))}
                  >
                    {t("拒绝访问")}
                  </Button>
                  <Button
                    data-testid="mcp-approve"
                    loading={(pending || redirecting) === "approve"}
                    className="rounded-full bg-neutral-900 text-white hover:bg-neutral-800"
                    disabled={busy || !!redirecting}
                    onClick={() => run("approve", () => decide("approve"))}
                  >
                    {t("允许访问")}
                  </Button>
                </div>
              </div>
            </Panel>
          )}
        </div>
      </main>
    );
  }
  const server = "channel-ordering";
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
      <PageHeader title={t("MCP与智能体")} />
      <article className="w-full max-w-3xl space-y-5 text-sm [overflow-wrap:anywhere]">
        {configs.map(({ name, code }) => (
          <section key={name} className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold">
                {t("{name} 配置", { name })}
              </h2>
              <Button
                data-testid={"mcp-copy-" + name}
                variant="outline"
                size="sm"
                disabled={busy}
                loading={pending === "copy:" + name}
                onClick={() => run("copy:" + name, () => copy(name, code))}
              >
                {pending !== "copy:" + name && <Copy />}
                {t(copied === name ? "已复制" : "复制配置")}
              </Button>
            </div>
            <pre className="overflow-x-auto rounded-xl bg-zinc-950 p-4 text-[13px] leading-6 text-sky-200 sm:p-5">
              <code>{code}</code>
            </pre>
          </section>
        ))}
        {error && (
          <p role="alert" className="text-destructive">
            {t(error)}
          </p>
        )}
        <details onToggle={(event) => setManage(event.currentTarget.open)}>
          <summary className="mb-3 cursor-pointer font-medium">
            {t("管理我的授权")}
          </summary>
          {!grants && !error && <LoadingRows label={t("正在加载…")} />}
          {grants && (
            <Panel className="divide-y px-5">
              <h2 className="py-4 font-semibold">{t("已授权的客户端")}</h2>
              {!grants.length && (
                <p className="py-5 text-muted-foreground">
                  {t("暂无已授权的客户端")}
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
                      {t("到期时间")}{" "}
                      {new Date(grant.expiresAt).toLocaleString(locale)}
                      <br />
                      {t("最近使用")}{" "}
                      {grant.lastUsedAt === null
                        ? t("尚未使用")
                        : new Date(grant.lastUsedAt).toLocaleString(locale)}
                    </p>
                  </div>
                  <Button
                    data-testid="mcp-revoke"
                    variant="outline"
                    disabled={busy}
                    loading={pending === "revoke:" + grant.id}
                    onClick={() =>
                      run("revoke:" + grant.id, () => revoke(grant.id))
                    }
                  >
                    {t("撤销授权")}
                  </Button>
                </div>
              ))}
            </Panel>
          )}
        </details>
      </article>
    </>
  );
}
