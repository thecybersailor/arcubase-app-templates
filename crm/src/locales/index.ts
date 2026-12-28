import { appEn } from "./app.js";
import { mcpEn } from "./mcp.js";

export const languages = [
  { value: "zh-CN", label: "简体中文" },
  { value: "en-US", label: "English" },
] as const;
export type Locale = (typeof languages)[number]["value"];
export const workspaceEn = {
  用户菜单: "User menu",
  语言: "Language",
  主导航: "Main navigation",
  切换导航: "Toggle navigation",
  关闭导航: "Close navigation",
  "用户菜单，{user}": "User menu, {user}",
  退出登录: "Sign out",
  设置: "Settings",
  MCP与智能体: "MCP & Agents",
};
const english: Record<string, string> = { ...appEn, ...workspaceEn, ...mcpEn };

export function resolveLocale(saved: string | null, language: string): Locale {
  const selected = languages.find(({ value }) => value === saved);
  if (selected) return selected.value;
  return /^zh(-|$)/i.test(language) ? "zh-CN" : "en-US";
}

export function translator(locale: Locale) {
  return function t(
    key: string,
    values?: Record<string, string | number | bigint>,
  ): string {
    const label =
      locale === "en-US" && Object.hasOwn(english, key) ? english[key] : key;
    if (!values) return label;
    return label.replace(/\{(\w+)\}/g, (match, name) =>
      Object.hasOwn(values, name) ? String(values[name]) : match,
    );
  };
}
