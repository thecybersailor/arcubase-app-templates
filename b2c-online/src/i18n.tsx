import { Button } from "@/components/ui/button";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
import { Languages } from "lucide-react";
import { commonZh } from "./locales/common";
import { catalogZh } from "./locales/catalog";
import { ordersZh } from "./locales/orders";
import { overviewZh } from "./locales/overview";

type Locale = "zh-CN" | "en-US";
type Values = Record<string, string | number | bigint>;
const zh: Record<string, string> = {
  ...catalogZh,
  ...ordersZh,
  ...overviewZh,
  ...commonZh,
};
const preference = "arcubase.b2c-online.merchant.locale";
function initialLocale(): Locale {
  try {
    const saved = localStorage.getItem(preference);
    if (saved === "zh-CN" || saved === "en-US") return saved;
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

export function LanguageSwitch() {
  const { locale, change } = useI18n();
  const next = locale === "en-US" ? "zh-CN" : "en-US";
  const label = next === "zh-CN" ? "简体中文" : "English";
  return (
    <Button
      variant="ghost"
      className="language-switch"
      type="button"
      lang={next}
      aria-label={label}
      title={label}
      onClick={() => change(next)}
    >
      <Languages aria-hidden />
      <span>{label}</span>
    </Button>
  );
}
