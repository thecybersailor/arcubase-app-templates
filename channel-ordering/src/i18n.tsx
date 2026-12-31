import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
import { resolveLocale, translator, type Locale } from "./locales/index.js";

const preference = "arcubase.channel-ordering.locale";
const titles = {
  "zh-CN": "渠道订货系统 · Arcubase",
  "en-US": "Channel Ordering · Arcubase",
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
    // ignore storage errors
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
      // ignore storage errors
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
