import { UserMenu } from "./UserMenu.js";
import { useI18n } from "../i18n.js";
import { useState } from "react";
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
import { Boxes } from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { ErpClients } from "../lib/clients.js";
import App from "../App.js";
import { Button } from "./ui/button.js";
import { Skeleton } from "./ui/skeleton.js";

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
  const session = useQuery(
    api.session.me,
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
  if (leaving || isLoading || (isAuthenticated && !session))
    return (
      <main
        role="status"
        className="grid min-h-screen place-content-center gap-3"
      >
        <UserMenu />
        <Skeleton className="h-3 w-52" />
        {t("正在核验登录身份与岗位权限…")}
      </main>
    );
  if (isAuthenticated && session?.status === "active")
    return (
      <App authClient={authClient} session={session} onSignOut={signOut} />
    );
  return (
    <main className="grid min-h-screen place-items-center bg-muted/40 p-5">
      <section className="w-full max-w-sm rounded-xl border bg-background p-7 shadow-sm">
        <div className="flex justify-end mb-4">
          <UserMenu />
        </div>
        <h1 className="mb-2 flex items-center gap-3 text-xl font-semibold">
          <Boxes className="text-primary" />
          {t("轻进销存")}
        </h1>
        {isAuthenticated ? (
          <>
            <p role="alert" className="my-5">
              {t("当前账号未绑定有效组织成员或没有可用岗位，请联系管理员。")}
            </p>
            <Button onClick={signOut}>{t("退出登录")}</Button>
          </>
        ) : (
          <>
            <p className="mb-6 text-sm text-muted-foreground">
              {t("请使用公司账号登录")}
            </p>
            <AuthConfig
              localization={locale === "zh-CN" ? zhCN : enUS}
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
