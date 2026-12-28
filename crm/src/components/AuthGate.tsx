import React, { useState } from "react";
import { AuthConfig, Passkey, Password, WeChat, zhCN } from "@arcubase-packages/auth-react";
import { useArcubaseAuth, useMutation, useQuery } from "arcubase/react";
import { Building2, LogOut, ShieldAlert, UserPlus } from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { CrmClients } from "../lib/clients.js";
import { errorMessage } from "../lib/format.js";
import { Button } from "./ui.js";

export interface ActiveSession {
  status: "active";
  member: {
    _id: string;
    name: string;
    email?: string;
    title?: string;
    departmentName: string;
  };
  roles: { _id: string; key: string; name: string }[];
  permissions: Record<string, { allowed: boolean; scopes: string[] }>;
  useLeads: boolean;
}

export function AuthGate({
  clients: { authClient, methods },
  onResetLocalState,
  children,
}: {
  clients: CrmClients;
  onResetLocalState: () => void;
  children: (session: ActiveSession, onSignOut: () => Promise<void>) => React.ReactNode;
}) {
  const { isLoading, isAuthenticated } = useArcubaseAuth();
  const me = useQuery(api.session.me, isAuthenticated ? {} : "skip");
  const bootstrapAdmin = useMutation(api.session.bootstrapAdmin);

  const [bootName, setBootName] = useState("");
  const [bootDept, setBootDept] = useState("销售中心");
  const [bootError, setBootError] = useState("");
  const [bootPending, setBootPending] = useState(false);

  const handleSignOut = async () => {
    onResetLocalState();
    try {
      await authClient.signOut();
    } finally {
      onResetLocalState();
    }
  };

  if (isLoading || (isAuthenticated && me === undefined)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
          <p className="mt-3 text-sm text-slate-500">正在核验登录身份与组织权限…</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !me || me.status === "unauthenticated") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-10">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-slate-900">Arcubase CRM</h1>
              <p className="text-xs text-slate-500">请使用组织身份登录以进入销售工作台</p>
            </div>
          </div>

          <AuthConfig authClient={authClient} localization={zhCN}>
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
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-sm">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-500" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">账号已离职停用</h2>
          <p className="mt-1.5 text-sm text-slate-500">
            成员「{me.memberName}」在组织档案中处于离职状态，无法访问 CRM 业务数据。如有疑问请联系管理员。
          </p>
          <div className="mt-5 flex justify-center">
            <Button variant="outline" onClick={() => void handleSignOut()}>
              <LogOut className="h-4 w-4" />
              退出登录
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (me.status === "unlinked") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          <div className="flex items-center gap-2.5 text-indigo-600">
            <UserPlus className="h-6 w-6" />
            <h2 className="text-base font-semibold text-slate-900">
              {me.canBootstrap ? "首次初始化 CRM 组织" : "账号尚未绑定组织成员"}
            </h2>
          </div>

          {me.canBootstrap ? (
            <form
              className="mt-4 space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                setBootPending(true);
                setBootError("");
                try {
                  await bootstrapAdmin({
                    name: bootName || me.displayName,
                    departmentName: bootDept,
                  });
                } catch (err) {
                  setBootError(errorMessage(err));
                } finally {
                  setBootPending(false);
                }
              }}
            >
              <p className="text-xs text-slate-500">
                检测到当前实例尚无组织成员。您可以将当前登录身份初始化为首位 CRM 管理员，同时自动创建默认销售阶段、丢单原因与角色矩阵。
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-700">您的姓名</label>
                <input
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  value={bootName}
                  placeholder={me.displayName}
                  onChange={(e) => setBootName(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">初始根部门名称</label>
                <input
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  value={bootDept}
                  onChange={(e) => setBootDept(e.target.value)}
                />
              </div>
              {bootError && <p className="text-xs text-rose-600">{bootError}</p>}
              <div className="flex items-center justify-between pt-2">
                <Button type="button" variant="outline" onClick={() => void handleSignOut()}>
                  退出登录
                </Button>
                <Button type="submit" variant="primary" disabled={bootPending}>
                  {bootPending ? "初始化中…" : "初始化并进入 CRM"}
                </Button>
              </div>
            </form>
          ) : (
            <div className="mt-3 space-y-4">
              <p className="text-sm text-slate-600">
                您已通过身份认证，但当前登录标识尚未绑定到组织成员。请将下方标识提供给管理员完成绑定：
              </p>
              <div className="rounded-lg bg-slate-100 px-3 py-2 font-mono text-xs text-slate-700 break-all">
                {me.identityKey}
              </div>
              <Button variant="outline" onClick={() => void handleSignOut()}>
                <LogOut className="h-4 w-4" />
                切换其他账号
              </Button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return <>{children(me as ActiveSession, handleSignOut)}</>;
}
