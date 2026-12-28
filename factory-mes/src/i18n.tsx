import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
import { resolveLocale, translator, type Locale } from "./locales/index.js";

const preference = "arcubase.factory-mes.locale";
const titles = {
  "zh-CN": "生产管理系统 · Arcubase",
  "en-US": "Factory MES · Arcubase",
};
const translate = {
  "zh-CN": translator("zh-CN"),
  "en-US": translator("en-US"),
};
const LanguageContext = createContext<{
  locale: Locale;
  t: ReturnType<typeof translator>;
  change: (next: Locale) => void;
} | null>(null);

function initialLocale() {
  let saved = null;
  try {
    saved = localStorage.getItem(preference);
  } catch {
    // Keep language selection available when browser storage is blocked.
  }
  return resolveLocale(saved, navigator.language);
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState(initialLocale);
  useLayoutEffect(() => {
    document.documentElement.lang = locale;
    document.title = titles[locale];
  }, [locale]);

  function change(next: Locale) {
    setLocale(next);
    try {
      localStorage.setItem(preference, next);
    } catch {
      // The selection still applies until the next reload.
    }
  }

  return (
    <LanguageContext.Provider value={{ locale, t: translate[locale], change }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useI18n() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error("Missing LanguageProvider");
  return context;
}
