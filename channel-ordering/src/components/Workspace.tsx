import { useI18n } from "../i18n.js";
import { McpConnect } from "./McpConnect.js";
import {
  Component,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useArcubaseConnectionState, useMutation } from "arcubase/react";
import {
  BarChart3,
  Building2,
  ClipboardCheck,
  ClipboardList,
  Layers3,
  Package,
  ScrollText,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Store,
  Truck,
  Warehouse,
} from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { AppProps } from "../App.js";
import { AppShell, PageHeader, Panel } from "./workspace-layout.js";
import { Button } from "./ui/button.js";
import { Input } from "./ui/input.js";
import { NativeSelect } from "./ui/native-select.js";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "./ui/empty.js";
import { useAction } from "../lib/request.js";
import { Analytics } from "../pages/Analytics.js";
import { ChannelOrders } from "../pages/ChannelOrders.js";
import { Events } from "../pages/Events.js";
import { RetailSales } from "../pages/RetailSales.js";
import { Purchases } from "../pages/Purchases.js";
import { Inventory } from "../pages/Inventory.js";
import { Counts } from "../pages/Counts.js";
import { Ledger } from "../pages/Ledger.js";
import { Products } from "../pages/Products.js";
import { Parties } from "../pages/Parties.js";

export type PageKey =
  | "analytics"
  | "channel-orders"
  | "events"
  | "retail"
  | "purchases"
  | "inventory"
  | "counts"
  | "ledger"
  | "products"
  | "parties";

const roleLabels: Record<string, string> = {
  distributor_admin: "经销商主管",
  warehouse_staff: "仓管员",
  store_manager: "门店店长",
};

const pageMeta: Record<
  PageKey,
  { title: string; permission: string; icon: typeof BarChart3 }
> = {
  analytics: { title: "经营看板", permission: "analytics.read", icon: BarChart3 },
  "channel-orders": { title: "渠道订货", permission: "orders.read", icon: ShoppingBag },
  events: { title: "订货活动", permission: "events.read", icon: Sparkles },
  retail: { title: "门店零售", permission: "retail.read", icon: Store },
  purchases: { title: "上游采购", permission: "purchases.read", icon: Truck },
  inventory: { title: "库存余额", permission: "inventory.read", icon: Warehouse },
  counts: { title: "库存盘点", permission: "counts.read", icon: ClipboardCheck },
  ledger: { title: "库存流水", permission: "ledger.read", icon: ScrollText },
  products: { title: "商品与价格", permission: "products.read", icon: Package },
  parties: { title: "经营主体", permission: "parties.read", icon: Building2 },
};

const navGroups: { label: string; icon: typeof Layers3; pages: PageKey[] }[] = [
  { label: "经营概览", icon: BarChart3, pages: ["analytics"] },
  {
    label: "渠道与交易",
    icon: ClipboardList,
    pages: ["channel-orders", "events", "retail", "purchases"],
  },
  {
    label: "库存与账本",
    icon: Warehouse,
    pages: ["inventory", "counts", "ledger"],
  },
  { label: "基础资料", icon: Layers3, pages: ["products", "parties"] },
];

class SubscriptionBoundary extends Component<
  { children: ReactNode; t: (key: string) => string },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div role="alert" className="flex flex-col items-center gap-4 p-8">
        {this.props.t("连接中断，工作区已暂停。")}
        <Button onClick={() => this.setState({ failed: false })}>
          {this.props.t("重试")}
        </Button>
      </div>
    ) : (
      this.props.children
    );
  }
}

const currentAddress = () => location.pathname + location.search + location.hash;

export function Workspace({ session, onSignOut, authClient }: AppProps) {
  const { t } = useI18n();
  const { isWebSocketConnected: connected } = useArcubaseConnectionState();
  const can = (permission: string) => session.permissions.includes(permission);
  const allowed = (p: PageKey) =>
    Object.hasOwn(pageMeta, p) && can(pageMeta[p].permission);

  const prefKey = "channel-ordering.home." + session.member._id;
  const [preferred, setPreferred] = useState<PageKey | null>(() => {
    try {
      return localStorage.getItem(prefKey) as PageKey | null;
    } catch {
      return null;
    }
  });
  const landing: PageKey =
    preferred && allowed(preferred) ? preferred : (session.home as PageKey);
  const home = "/" + landing;

  const [path, setPath] = useState(() =>
    currentAddress() === "/" ? home : currentAddress(),
  );
  const [leaving, setLeaving] = useState(false);
  const leaveLock = useRef(false);

  useEffect(() => {
    if (location.pathname === "/") history.replaceState(null, "", home);
    const onPop = () => setPath(currentAddress() === "/" ? home : currentAddress());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [home]);

  const navigate = useCallback((href: string) => {
    if (href !== currentAddress()) history.pushState(null, "", href);
    setPath(href);
  }, []);

  const pathname = path.split(/[?#]/)[0];
  const hasMcpRequest =
    pathname === "/mcp-connect" &&
    new URLSearchParams(path.split("?")[1] ?? "").has("request");

  // Full-screen MCP consent route (outside AppShell per app-mcp.md)
  if (hasMcpRequest) {
    return (
      <main className="mx-auto min-h-screen max-w-2xl p-6">
        <McpConnect authClient={authClient} member={session.member.name} />
      </main>
    );
  }

  const visibleGroups = navGroups
    .map((group) => ({
      label: t(group.label),
      icon: group.icon,
      items: group.pages
        .filter(allowed)
        .map((p) => ({
          label: t(pageMeta[p].title),
          href: "/" + p,
          icon: pageMeta[p].icon,
        })),
    }))
    .filter((g) => g.items.length > 0);

  const pageKey = (pathname.startsWith("/") ? pathname.slice(1) : pathname) as PageKey;
  const activeGroup = visibleGroups.find((g) =>
    g.items.some((item) => item.href === pathname),
  );
  const activeTitle =
    pathname === "/settings"
      ? t("设置")
      : pathname === "/mcp-connect"
        ? t("MCP与智能体")
        : Object.hasOwn(pageMeta, pageKey)
          ? t(pageMeta[pageKey].title)
          : t("渠道订货系统");

  const roleText = session.roles
    .map((r) => t(roleLabels[r] ?? r))
    .join(" / ");
  const subtitle = session.partyName
    ? `${session.company} · ${session.partyName}`
    : session.company;

  async function handleLogout() {
    if (leaveLock.current) return;
    leaveLock.current = true;
    setLeaving(true);
    try {
      await onSignOut();
    } finally {
      leaveLock.current = false;
      setLeaving(false);
    }
  }

  function renderBody() {
    if (pathname === "/mcp-connect") {
      return <McpConnect authClient={authClient} member={session.member.name} />;
    }
    if (pathname === "/settings") {
      return (
        <SettingsView
          session={session}
          landing={landing}
          allowedPages={(Object.keys(pageMeta) as PageKey[]).filter(allowed)}
          onChangeLanding={(next) => {
            setPreferred(next);
            try {
              localStorage.setItem(prefKey, next);
            } catch {
              // ignore
            }
          }}
        />
      );
    }
    if (!Object.hasOwn(pageMeta, pageKey) || !allowed(pageKey)) {
      return (
        <Panel>
          <Empty>
            <EmptyHeader>
              <ShieldAlert className="size-8 text-muted-foreground" />
              <EmptyTitle>{t("无权访问")}</EmptyTitle>
              <EmptyDescription>{t("当前岗位无法访问该页面。")}</EmptyDescription>
            </EmptyHeader>
            <Button onClick={() => navigate(home)}>{t("返回首页")}</Button>
          </Empty>
        </Panel>
      );
    }

    switch (pageKey) {
      case "analytics":
        return <Analytics session={session} onNavigate={navigate} />;
      case "channel-orders":
        return <ChannelOrders session={session} />;
      case "events":
        return <Events session={session} onNavigate={navigate} />;
      case "retail":
        return <RetailSales session={session} />;
      case "purchases":
        return <Purchases session={session} />;
      case "inventory":
        return <Inventory session={session} />;
      case "counts":
        return <Counts session={session} />;
      case "ledger":
        return <Ledger session={session} />;
      case "products":
        return <Products session={session} />;
      case "parties":
        return <Parties session={session} />;
    }
  }

  return (
    <AppShell
      brand={t("渠道订货系统")}
      subtitle={subtitle}
      user={session.member.name}
      role={roleText}
      groups={visibleGroups}
      settingsHref="/settings"
      active={pathname}
      section={activeGroup?.label}
      title={activeTitle}
      onNavigate={navigate}
      onLogout={handleLogout}
      logoutDisabled={leaving}
    >
      {!connected && (
        <div
          role="status"
          className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-800"
        >
          {t("正在同步实时连接…")}
        </div>
      )}
      <SubscriptionBoundary t={t}>{renderBody()}</SubscriptionBoundary>
    </AppShell>
  );
}

function SettingsView({
  session,
  landing,
  allowedPages,
  onChangeLanding,
}: {
  session: AppProps["session"];
  landing: PageKey;
  allowedPages: PageKey[];
  onChangeLanding: (p: PageKey) => void;
}) {
  const { t } = useI18n();
  const updateCompany = useMutation(api.session.updateCompany);
  const action = useAction();
  const [companyName, setCompanyName] = useState(session.company);
  const canEditCompany = session.permissions.includes("settings.write");

  return (
    <div className="space-y-4">
      <PageHeader title={t("设置")} />
      <Panel>
        <div className="max-w-md space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="pref-home" className="text-sm font-medium">
              {t("默认首页")}
            </label>
            <NativeSelect
              id="pref-home"
              value={landing}
              onChange={(e) => onChangeLanding(e.target.value as PageKey)}
            >
              {allowedPages.map((p) => (
                <option key={p} value={p}>
                  {t(pageMeta[p].title)}
                </option>
              ))}
            </NativeSelect>
          </div>

          {canEditCompany && (
            <form
              className="space-y-3 border-t pt-4"
              onSubmit={(e) => {
                e.preventDefault();
                void action.run(
                  "save-company",
                  (requestId) =>
                    updateCompany({ requestId, name: companyName }),
                  t("设置已保存"),
                );
              }}
            >
              <div className="space-y-1.5">
                <label htmlFor="company-name" className="text-sm font-medium">
                  {t("企业名称")}
                </label>
                <Input
                  id="company-name"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  required
                />
              </div>
              {action.banner && (
                <p
                  role="status"
                  className={
                    action.banner.kind === "error"
                      ? "text-sm text-destructive"
                      : "text-sm text-emerald-700"
                  }
                >
                  {action.banner.text}
                </p>
              )}
              <Button
                type="submit"
                disabled={action.busy}
                aria-busy={action.busy}
              >
                {action.busy ? t("保存中…") : t("保存设置")}
              </Button>
            </form>
          )}
        </div>
      </Panel>
    </div>
  );
}
