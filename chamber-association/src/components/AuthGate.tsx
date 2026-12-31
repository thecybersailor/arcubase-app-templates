import { Loading, AsyncForm, SubmitButton, Spinner, usePendingAction } from "./feedback.js";
import { UserMenu } from "./UserMenu.js";
import { useI18n } from "../i18n.js";
import { Input } from "./ui/input.js";
import React, { useState } from "react";
import { AuthConfig, Passkey, Password, WeChat, enUS, zhCN } from "@arcubase-packages/auth-react";
import { useArcubaseAuth, useMutation, useQuery } from "arcubase/react";
import { Building2, ShieldAlert, UserPlus } from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { ChamberClients } from "../lib/clients.js";
import { errorMessage } from "../lib/format.js";
import { Button } from "./ui.js";

export interface ActiveSession {
  status: "ready";
  member: {
    _id: string;
    name: string;
    email?: string;
  };
  profile: {
    realName: string;
    companyName?: string;
    title?: string;
    industry?: string;
    region?: string;
    pointsBalance: number;
    membershipTier?: string;
    duesStatus: string;
  } | null;
  verified: boolean;
  roles: { _id: string; key: string; name: string }[];
  permissions: Record<string, { allowed: boolean; scopes: string[] }>;
  assistantCount: number;
}

export function AuthGate({
  clients: { authClient, methods },
  onResetLocalState,
  children,
}: {
  clients: ChamberClients;
  onResetLocalState: () => void;
  children: (
    session: ActiveSession,
    onSignOut: () => Promise<void>,
    signingOut: boolean,
  ) => React.ReactNode;
}) {
  const { t, locale } = useI18n();
  const { isLoading, isAuthenticated } = useArcubaseAuth();
  const me = useQuery(api.session.me, isAuthenticated ? {} : "skip");
  const bootstrapAdmin = useMutation(api.session.bootstrapAdmin);
  const submitProfile = useMutation(api.session.submitProfile);

  const [bootName, setBootName] = useState("");
  const [bootCompany, setBootCompany] = useState("");
  const [bootError, setBootError] = useState("");
  const [bootPending, setBootPending] = useState(false);
  const [profileForm, setProfileForm] = useState({
    realName: "",
    companyName: "",
    title: "",
    industry: "",
    region: "",
  });
  const [profileError, setProfileError] = useState("");
  const [profilePending, setProfilePending] = useState(false);

  const logout = usePendingAction();
  const handleSignOut = () =>
    logout.run(async () => {
      onResetLocalState();
      try {
        await authClient.signOut();
      } finally {
        onResetLocalState();
      }
    });

  if (isLoading || (isAuthenticated && me === undefined)) {
    return location.pathname === "/mcp-connect" &&
      new URLSearchParams(location.search).has("request") ? (
      <main className="grid min-h-dvh place-items-center p-5">
        <div className="w-full max-w-xl">
          <Loading variant="form" />
        </div>
      </main>
    ) : (
      <Loading variant="shell" />
    );
  }

  if (!isAuthenticated || !me || me.status === "unauthenticated") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-stone-50 px-4 py-10">
        <UserMenu className="absolute top-4 right-4" />
        <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-7 shadow-sm">
          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-white">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-stone-900">商会协会服务平台</h1>
              <p className="text-xs text-stone-500">{t("请使用组织身份登录以进入会员服务平台")}</p>
            </div>
          </div>
          <AuthConfig authClient={authClient} localization={locale === "en-US" ? enUS : zhCN}>
            {methods.wechat && <WeChat />}
            {methods.passkey && <Passkey />}
            {methods.password && <Password />}
          </AuthConfig>
        </div>
      </div>
    );
  }

  if (me.status === "departed") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50 px-4">
        <UserMenu className="absolute top-4 right-4" />
        <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-7 text-center shadow-sm">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-500" />
          <h2 className="mt-3 text-base font-semibold text-stone-900">{t("账号已离职停用")}</h2>
          <p className="mt-1.5 text-sm text-stone-500">
            {t("该账号对应的组织成员已离职，如需恢复请联系管理员。")}
          </p>
          <Button className="mt-5" variant="outline" onClick={() => void handleSignOut()}>
            {t("退出登录")}
          </Button>
        </div>
      </div>
    );
  }

  if (me.status === "unlinked") {
    if (me.canBootstrap) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-stone-50 px-4">
          <UserMenu className="absolute top-4 right-4" />
          <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-7 shadow-sm">
            <div className="mb-4 flex items-center gap-3">
              <UserPlus className="h-8 w-8 text-primary" />
              <div>
                <h2 className="text-base font-semibold">{t("初始化管理员")}</h2>
                <p className="text-xs text-stone-500">
                  {t("当前环境还没有组织成员，可创建首位平台管理员。")}
                </p>
              </div>
            </div>
            <AsyncForm
              className="space-y-3"
              onSubmit={async () => {
                setBootError("");
                setBootPending(true);
                try {
                  await bootstrapAdmin({
                    realName: bootName.trim() || me.displayName,
                    companyName: bootCompany.trim() || undefined,
                  });
                } catch (err) {
                  setBootError(errorMessage(err));
                } finally {
                  setBootPending(false);
                }
              }}
            >
              <label className="block text-sm">
                <span className="mb-1 block text-stone-600">{t("真实姓名")}</span>
                <Input value={bootName} onChange={(e) => setBootName(e.target.value)} placeholder={me.displayName} />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-stone-600">{t("公司名称")}</span>
                <Input value={bootCompany} onChange={(e) => setBootCompany(e.target.value)} />
              </label>
              {bootError && <p className="text-sm text-rose-600">{bootError}</p>}
              <SubmitButton disabled={bootPending} className="w-full">
                {bootPending ? <Spinner /> : t("创建并进入")}
              </SubmitButton>
            </AsyncForm>
          </div>
        </div>
      );
    }
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50 px-4">
        <UserMenu className="absolute top-4 right-4" />
        <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-7 text-center shadow-sm">
          <h2 className="text-base font-semibold">{t("账号尚未绑定会员")}</h2>
          <p className="mt-2 text-sm text-stone-500">{t("请联系会务人员为您绑定会员身份。")}</p>
          <Button className="mt-5" variant="outline" onClick={() => void handleSignOut()}>
            {t("退出登录")}
          </Button>
        </div>
      </div>
    );
  }

  if (me.status === "ready" && !me.verified) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50 px-4">
        <UserMenu className="absolute top-4 right-4" />
        <div className="w-full max-w-lg rounded-2xl border border-stone-200 bg-white p-7 shadow-sm">
          <h2 className="text-base font-semibold">{t("请先完成实名认证")}</h2>
          <p className="mt-1.5 text-sm text-stone-500">
            {t("提交资料后，会务人员审核通过即可使用供需、通讯录、活动等核心功能。")}
          </p>
          <AsyncForm
            className="mt-4 space-y-3"
            onSubmit={async () => {
              setProfileError("");
              setProfilePending(true);
              try {
                await submitProfile({
                  realName: profileForm.realName.trim() || me.member.name,
                  companyName: profileForm.companyName.trim() || undefined,
                  title: profileForm.title.trim() || undefined,
                  industry: profileForm.industry.trim() || undefined,
                  region: profileForm.region.trim() || undefined,
                });
              } catch (err) {
                setProfileError(errorMessage(err));
              } finally {
                setProfilePending(false);
              }
            }}
          >
            {(
              [
                ["realName", "真实姓名"],
                ["companyName", "公司名称"],
                ["title", "职务"],
                ["industry", "行业"],
                ["region", "地区"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="block text-sm">
                <span className="mb-1 block text-stone-600">{label}</span>
                <Input
                  value={profileForm[key]}
                  onChange={(e) => setProfileForm((prev) => ({ ...prev, [key]: e.target.value }))}
                />
              </label>
            ))}
            {profileError && <p className="text-sm text-rose-600">{profileError}</p>}
            <div className="flex gap-2">
              <SubmitButton disabled={profilePending}>{t("提交实名资料")}</SubmitButton>
              <Button type="button" variant="outline" onClick={() => void handleSignOut()}>
                {t("退出登录")}
              </Button>
            </div>
          </AsyncForm>
        </div>
      </div>
    );
  }

  if (me.status !== "ready") {
    return <Loading variant="shell" />;
  }

  return children(me as ActiveSession, handleSignOut, logout.pending);
}
