export const languages = [
  { value: "zh-CN", label: "简体中文" },
  { value: "en-US", label: "English" },
] as const;
export type Locale = (typeof languages)[number]["value"];

const dict = {
  "zh-CN": {
    "会员": "会员",
    "会务人员": "会务人员",
    "平台管理员": "平台管理员",
    "请使用组织身份登录以进入会员服务平台": "请使用组织身份登录以进入会员服务平台",
    "账号已离职停用": "账号已离职停用",
    "该账号对应的组织成员已离职，如需恢复请联系管理员。": "该账号对应的组织成员已离职，如需恢复请联系管理员。",
    "退出登录": "退出登录",
    "初始化管理员": "初始化管理员",
    "当前环境还没有组织成员，可创建首位平台管理员。": "当前环境还没有组织成员，可创建首位平台管理员。",
    "真实姓名": "真实姓名",
    "公司名称": "公司名称",
    "创建并进入": "创建并进入",
    "账号尚未绑定会员": "账号尚未绑定会员",
    "请联系会务人员为您绑定会员身份。": "请联系会务人员为您绑定会员身份。",
    "请先完成实名认证": "请先完成实名认证",
    "提交资料后，会务人员审核通过即可使用供需、通讯录、活动等核心功能。": "提交资料后，会务人员审核通过即可使用供需、通讯录、活动等核心功能。",
    "提交实名资料": "提交实名资料",
    "请在 .env 中配置 {variables}。": "请在 .env 中配置 {variables}。",
    "无权访问": "无权访问",
    "您当前的角色无权访问此模块": "您当前的角色无权访问此模块",
    "关闭提示": "关闭提示",
    "用户菜单": "用户菜单",
    "用户菜单，{user}": "用户菜单，{user}",
    "语言": "语言",
    "主导航": "主导航",
    "切换导航": "切换导航",
    "关闭导航": "关闭导航",
    "设置": "设置",
    "MCP与智能体": "MCP与智能体",
    "请在独立窗口中打开「MCP与智能体」页面。": "请在独立窗口中打开「MCP与智能体」页面。",
    "请重新登录。": "请重新登录。",
  },
  "en-US": {
    "会员": "Member",
    "会务人员": "Staff",
    "平台管理员": "Admin",
    "请使用组织身份登录以进入会员服务平台": "Sign in with your organization account",
    "账号已离职停用": "Account deactivated",
    "该账号对应的组织成员已离职，如需恢复请联系管理员。": "This organization member has departed. Contact an admin to restore access.",
    "退出登录": "Sign out",
    "初始化管理员": "Bootstrap admin",
    "当前环境还没有组织成员，可创建首位平台管理员。": "No organization members yet. Create the first platform admin.",
    "真实姓名": "Full name",
    "公司名称": "Company",
    "创建并进入": "Create and continue",
    "账号尚未绑定会员": "Account not linked",
    "请联系会务人员为您绑定会员身份。": "Ask staff to link your membership.",
    "请先完成实名认证": "Complete real-name verification",
    "提交资料后，会务人员审核通过即可使用供需、通讯录、活动等核心功能。": "After staff approval you can use supply/demand, directory, and activities.",
    "提交实名资料": "Submit profile",
    "请在 .env 中配置 {variables}。": "Configure {variables} in .env.",
    "无权访问": "Access denied",
    "您当前的角色无权访问此模块": "Your role cannot access this module",
    "关闭提示": "Dismiss",
    "用户菜单": "User menu",
    "用户菜单，{user}": "User menu, {user}",
    "语言": "Language",
    "主导航": "Main navigation",
    "切换导航": "Toggle navigation",
    "关闭导航": "Close navigation",
    "设置": "Settings",
    "MCP与智能体": "MCP & Agents",
    "请在独立窗口中打开「MCP与智能体」页面。": "Open MCP & Agents in a top-level window.",
    "请重新登录。": "Please sign in again.",
  },
} as const;

export function resolveLocale(saved: string | null, navigatorLanguage: string): Locale {
  if (saved === "zh-CN" || saved === "en-US") return saved;
  return navigatorLanguage.toLowerCase().startsWith("zh") ? "zh-CN" : "en-US";
}

export function translator(locale: Locale) {
  const table = dict[locale];
  return (key: string, vars?: Record<string, string | number | bigint>) => {
    let text = (table as Record<string, string>)[key] ?? key;
    if (vars) {
      for (const [name, value] of Object.entries(vars)) {
        text = text.replace("{" + name + "}", String(value));
      }
    }
    return text;
  };
}
