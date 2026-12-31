import { UserMenu } from "./UserMenu.js";
import { useI18n } from "../i18n.js";
import { useRef, useState } from "react";
import {
  AuthConfig,
  Passkey,
  Password,
  WeChat,
  zhCN,
  enUS,
} from "@arcubase-packages/auth-react";
import { useArcubaseAuth, useQuery } from "arcubase/react";
import type { FunctionResult } from "arcubase/server";
import { Network } from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { ErpClients } from "../lib/clients.js";
import App from "../App.js";
import { Button } from "./ui/button.js";
import { LoadingRows } from "./LoadingRows.js";
import { runExclusive } from "../lib/runExclusive.js";

export type ActiveSession = Extract<
  FunctionResult<typeof api.session.me>,
  { status: "active" }
>;

export function AuthGate({
  clients: { authClient, methods },
}: {
  clients: ErpClients;
}) {
  const { t, locale } = useI18n();
  const { isLoading, isAuthenticated } = useArcubaseAuth();
  const [leaving, setLeaving] = useState(false);
  const signOutLock = useRef(false);
  const [failed, setFailed] = useState(false);
  const session = useQuery(api.session.me, isAuthenticated ? {} : "skip");

  function signOut() {
    return runExclusive(signOutLock, async () => {
      setLeaving(true);
      setFailed(false);
      try {
        await authClient.signOut();
        history.replaceState(null, "", "/");
      } catch (error) {
        if (session?.status === "active") throw error;
        setFailed(true);
      } finally {
        setLeaving(false);
      }
    });
  }

  if (isLoading || (isAuthenticated && !session)) {
    return (
      <main
        role="status"
        className="mx-auto flex min-h-screen w-full max-w-lg flex-col justify-center gap-4 p-5"
      >
        <UserMenu />
        <LoadingRows detail />
        {t("正在核验登录身份与岗位权限…")}
      </main>
    );
  }

  if (isAuthenticated && session?.status === "active") {
    return (
      <App authClient={authClient} session={session} onSignOut={signOut} />
    );
  }

  return (
    <main className="grid min-h-screen place-items-center bg-muted/40 p-5">
      <section className="w-full max-w-sm rounded-xl border bg-background p-7 shadow-sm">
        <div className="mb-4 flex justify-end">
          <UserMenu />
        </div>
        <h1 className="mb-2 flex items-center gap-3 text-xl font-semibold">
          <Network className="text-primary" />
          {t("渠道订货系统")}
        </h1>
        <p className="mb-5 text-sm text-muted-foreground">
          {t("多级渠道订货与库存账本")}
        </p>
        {isAuthenticated ? (
          <div className="space-y-4">
            <p role="alert" className="text-sm text-destructive">
              {t("当前账号未绑定有效成员或暂无可用岗位权限。")}
            </p>
            {failed && (
              <p role="alert" className="text-xs text-destructive">
                {t("退出失败，请重试。")}
              </p>
            )}
            <Button
              variant="outline"
              className="w-full"
              disabled={leaving}
              aria-busy={leaving}
              onClick={signOut}
            >
              {leaving ? t("正在退出…") : t("退出登录")}
            </Button>
          </div>
        ) : (
          <AuthConfig localization={locale === "zh-CN" ? zhCN : enUS} authClient={authClient}>
            <div className="space-y-4">
              {methods.password && <Password />}
              {methods.passkey && <Passkey />}
              {methods.wechat && <WeChat />}
            </div>
          </AuthConfig>
        )}
      </section>
    </main>
  );
}
