export function formatDateTime(locale: string, ts?: number): string {
  if (!ts) return "-";
  return new Intl.DateTimeFormat(locale, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ts));
}

export function formatDate(locale: string, ts?: number): string {
  if (!ts) return "-";
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ts));
}

export function errorMessage(err: unknown): string {
  if (err && typeof err === "object") {
    const e = err as { data?: { message?: string } | string; message?: string };
    if (typeof e.data === "string" && e.data) return e.data;
    if (e.data && typeof e.data === "object" && e.data.message) return e.data.message;
    if (e.message) return e.message.replace(/^Uncaught Error:\s*/i, "");
  }
  return "操作失败，请稍后重试";
}

export const LISTING_KIND_LABELS: Record<string, string> = {
  supply: "供方",
  demand: "需求",
  enterprise: "企业展示",
};

export const STATUS_META: Record<string, { label: string; cls: string }> = {
  draft: { label: "草稿", cls: "bg-stone-50 text-stone-700 border-stone-200" },
  pending: { label: "待审核", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  published: { label: "已发布", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  rejected: { label: "已驳回", cls: "bg-rose-50 text-rose-700 border-rose-200" },
  closed: { label: "已关闭", cls: "bg-stone-50 text-stone-500 border-stone-200" },
  approved: { label: "已通过", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  accepted: { label: "已接受", cls: "bg-sky-50 text-sky-700 border-sky-200" },
  completed: { label: "已完成", cls: "bg-violet-50 text-violet-700 border-violet-200" },
  cancelled: { label: "已取消", cls: "bg-stone-50 text-stone-500 border-stone-200" },
  attended: { label: "已参加", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
};

export function roleLabel(role: { key: string; name: string }, t: (key: string) => string) {
  if (role.key === "member" && role.name === "会员") return t("会员");
  if (role.key === "staff" && role.name === "会务人员") return t("会务人员");
  if (role.key === "chamber_admin" && role.name === "平台管理员") return t("平台管理员");
  return role.name;
}
