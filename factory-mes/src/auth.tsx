import { UserMenu } from "./components/UserMenu.js";
import { errorMessage } from "./locales/messages";
import { useI18n } from "./i18n";
import { ConfirmationProvider } from "./Dialogs";
import { useState, useRef, useEffect } from "react";
import {
  AuthConfig,
  Passkey,
  Password,
  WeChat,
  enUS,
  zhCN,
} from "@arcubase-packages/auth-react";
import { useArcubaseAuth, useQuery, useMutation } from "arcubase/react";
import { type Snapshot, type Props, OperationRejected } from "./types";
import { Boxes } from "lucide-react";
import { api } from "../arcubase/_generated/api.js";
import type { MesClients } from "./lib/clients.js";
import App from "./App.js";
import { Button } from "./components/ui/button.js";
import { Skeleton } from "./components/ui/skeleton.js";

export function AuthGate({
  clients: { authClient, methods },
}: {
  clients: MesClients;
}) {
  const { t: tr, locale } = useI18n();

  const { isLoading, isAuthenticated } = useArcubaseAuth();
  const [leaving, setLeaving] = useState(false);
  const session = useQuery(
    api.mes.snapshot,
    isAuthenticated && !leaving ? {} : "skip",
  );
  async function signOut() {
    setLeaving(true);
    history.replaceState(null, "", "/");
    try {
      await authClient.signOut();
    } finally {
      setLeaving(false);
    }
  }
  if (leaving || isLoading || (isAuthenticated && session === undefined))
    return (
      <main
        role="status"
        className="grid min-h-screen place-content-center gap-3"
      >
        <UserMenu />
        <Skeleton className="h-3 w-52" />
        {tr("正在核验登录身份与岗位权限…")}
      </main>
    );
  if (isAuthenticated && session)
    return (
      <Workspace
        authClient={authClient}
        key={session.me.id}
        data={session}
        logout={signOut}
      />
    );
  return (
    <main className="grid min-h-screen place-items-center bg-muted/40 p-5">
      <section className="w-full max-w-sm rounded-xl border bg-background p-7 shadow-sm">
        <div className="mb-2 flex justify-end">
          <UserMenu />
        </div>
        <h1 className="mb-2 flex items-center gap-3 text-xl font-semibold">
          <Boxes className="text-primary" />
          {tr("生产管理系统")}
        </h1>
        {isAuthenticated ? (
          <>
            <p role="alert" className="my-5">
              {tr("当前账号未绑定有效组织成员或没有可用岗位，请联系管理员。")}
            </p>
            <Button onClick={signOut}>{tr("退出登录")}</Button>
          </>
        ) : (
          <>
            <p className="mb-6 text-sm text-muted-foreground">
              {tr("请使用公司账号登录")}
            </p>
            <AuthConfig
              localization={locale === "en-US" ? enUS : zhCN}
              authClient={authClient}
            >
              {methods.wechat && <WeChat />}
              {methods.passkey && <Passkey />}
              {methods.password && <Password />}
            </AuthConfig>
          </>
        )}
      </section>
    </main>
  );
}
function Workspace({
  authClient,
  data,
  logout,
}: {
  authClient: MesClients["authClient"];
  data: Snapshot;
  logout: () => void;
}) {
  const { t: tr } = useI18n();

  const [path, setPath] = useState(() =>
    location.pathname === "/"
      ? window.innerWidth < 760
        ? "/m/work-orders"
        : "/production/work-orders"
      : location.pathname,
  );
  const [error, setError] = useState("");
  const execute = useMutation(api.mes.execute);
  const pending = useRef(
    new Map<string, Promise<{ id?: string; wageAmount?: string }>>(),
  );
  const retry = useRef(new Map<string, string>());
  useEffect(() => {
    const pop = () => setPath(location.pathname);
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);
  function go(next: string) {
    history.pushState(null, "", next);
    setPath(next);
    window.scrollTo(0, 0);
    setError("");
  }
  const run: Props["run"] = (action, input) => {
    const payload = JSON.stringify(input),
      key = action + payload;
    const prior = pending.current.get(key);
    if (prior) return prior;
    const requestId = retry.current.get(key) ?? crypto.randomUUID();
    retry.current.set(key, requestId);
    setError("");
    const job = execute({ action, payload, requestId })
      .then((raw) => {
        const result = JSON.parse(raw);
        retry.current.delete(key);
        if (result.error) throw new OperationRejected(result.error);
        return result;
      })
      .catch((e) => {
        const message = e.message || "操作失败，请重试";
        if (document.querySelector('[role="dialog"][data-state="open"]'))
          window.dispatchEvent(
            new CustomEvent("mes:error", { detail: message }),
          );
        else setError(message);
        throw e;
      })
      .finally(() => pending.current.delete(key));
    pending.current.set(key, job);
    return job;
  };
  return (
    <>
      <ConfirmationProvider>
        <App {...{ authClient, data, path, go, run, logout }} />
      </ConfirmationProvider>
      {error && (
        <Button
          variant="outline"
          className="h-auto whitespace-normal"
          role="alert"
          onClick={() => setError("")}
          style={{
            position: "fixed",
            zIndex: 2000,
            top: 16,
            left: "50%",
            transform: "translateX(-50%)",
            background: "#fff0ef",
            borderColor: "#e39490",
            color: "#ae3029",
            padding: 14,
            height: "auto",
          }}
        >
          {errorMessage(tr, error)}　×
        </Button>
      )}
    </>
  );
}
