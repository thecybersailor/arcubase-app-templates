export function formatMoney(locale: string, amount: number): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "CNY",
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatDateTime(locale: string, ts?: number): string {
  if (!ts) return "-";
  return new Intl.DateTimeFormat(locale, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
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

export const ACTIVITY_TYPE_LABELS: Record<string, string> = {
  call: "电话",
  meeting: "会议",
  email: "邮件",
  todo: "待办",
};

export const STATUS_META: Record<string, { label: string; cls: string }> = {
  open: { label: "进行中", cls: "bg-sky-50 text-sky-700 border-sky-200" },
  won: { label: "已赢单", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  lost: { label: "已丢单", cls: "bg-rose-50 text-rose-700 border-rose-200" },
};

export function formatDate(locale: string, value?: string): string {
  if (!value) return "-";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, { timeZone: "UTC" }).format(date);
}

export function roleLabel(role: { key: string; name: string }, t: (key: string) => string) {
  if (role.key === "sales" && role.name === "销售") return t("销售");
  if (role.key === "sales_manager" && role.name === "销售主管") return t("销售主管");
  if (role.key === "crm_admin" && role.name === "CRM 管理员") return t("CRM 管理员");
  return role.name;
}
