import { mailZh } from "./locales/mail";
import { trackingZh } from "./locales/tracking";
import { printZh } from "./locales/print";
import { tagsZh } from "./locales/tags";
import { importsZh } from "./locales/imports";
import { integrationsZh } from "./locales/integrations";
import { mcpZh } from "./locales/mcp";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
import { commonZh } from "./locales/common";
import { catalogZh } from "./locales/catalog";
import { ordersZh } from "./locales/orders";
import { overviewZh } from "./locales/overview";

export const languages = [
  { value: "zh-CN", label: "简体中文" },
  { value: "en-US", label: "English" },
] as const;
type Locale = (typeof languages)[number]["value"];
type Values = Record<string, string | number | bigint>;
const zh: Record<string, string> = {
  ...catalogZh,
  ...ordersZh,
  ...overviewZh,
  ...commonZh,
  ...mcpZh,
  ...mailZh,
  ...tagsZh,
  "Staff inbox": "员工收件箱",
  "New support ticket": "新客服工单",
  "Paid order ready for fulfillment": "已付款订单待履约",
  "Unread ({count})": "未读（{count}）",
  "Recent notifications": "最近通知",
  "No notifications": "暂无通知",
  "Message unavailable": "消息不可用",
  "service.cancel": "取消订单",
  "service.refund": "申请退款",
  "service.freeze": "冻结余额",
  "service.release": "解除冻结",
  Result: "结果",
  Source: "来源",
  system: "系统",
  admin: "商家后台",
  success: "成功",
  processing: "处理中",
  "Search audit log": "搜索操作日志",
  ...trackingZh,
  ...printZh,
  ...importsZh,
  ...integrationsZh,
  "Audit log": "操作日志",
  "Inventory adjusted": "库存调整",
  "Staff access changed": "员工权限变更",
  "Last 100 changes": "最近 100 条变更",
  Operator: "操作人",
  Target: "变更对象",
  Before: "变更前",
  After: "变更后",
  "No changes yet": "暂无变更",
  disabled: "已停用",
  new: "新增",
  manager: "经理",
  fulfillment: "履约员工",
};
const preference = "arcubase.b2c-online.merchant.locale";
function initialLocale(): Locale {
  try {
    const saved = localStorage.getItem(preference);
    const selected = languages.find(({ value }) => value === saved);
    if (selected) return selected.value;
  } catch {
    /* Keep the switch available when browser storage is blocked. */
  }
  return /^zh(-|$)/i.test(navigator.language) ? "zh-CN" : "en-US";
}

function messages(locale: Locale) {
  function t(key: string, values?: Values) {
    const message =
      locale === "zh-CN" && Object.hasOwn(zh, key) ? zh[key] : key;
    return values
      ? message.replace(/\{(\w+)\}/g, (match, name) =>
          Object.hasOwn(values, name) ? String(values[name]) : match,
        )
      : message;
  }
  const calendar = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
  });
  function errorText(message: string) {
    if (!message || locale === "en-US") return message;
    const reason = message.replace(/^Error: /, "");
    return Object.hasOwn(zh, reason)
      ? t(reason)
      : t("Operation failed ({reason})", { reason: message });
  }
  return {
    locale,
    t,
    date: (value: number) => calendar.format(value),
    errorText,
  };
}

const LanguageContext = createContext<
  (ReturnType<typeof messages> & { change: (locale: Locale) => void }) | null
>(null);
export function useI18n() {
  const value = useContext(LanguageContext);
  if (!value) throw Error("Missing LanguageProvider");
  return value;
}
export function LanguageProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState(initialLocale);
  const value = messages(locale);
  function change(next: Locale) {
    setLocale(next);
    try {
      localStorage.setItem(preference, next);
    } catch {
      /* Session only. */
    }
  }
  useLayoutEffect(() => {
    document.documentElement.lang = locale;
    document.title = value.t("Merchant · Arcubase");
  }, [locale]);
  return (
    <LanguageContext.Provider value={{ ...value, change }}>
      {children}
    </LanguageContext.Provider>
  );
}
