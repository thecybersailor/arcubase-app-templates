import { useI18n } from "../i18n.js";
import { McpConnect } from "./McpConnect.js";
import {
  Component,
  type ReactNode,
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";
import { useArcubaseConnectionState } from "arcubase/react";
import {
  Boxes,
  Package,
  Warehouse,
  ClipboardCheck,
  ScrollText,
  ShoppingCart,
  ReceiptText,
  Layers3,
  ClipboardList,
  ShieldAlert,
  LoaderCircle,
} from "lucide-react";
import type { AppProps } from "../App.js";
import { NativeSelect } from "./ui/native-select.js";
import { AppShell, PageHeader, Panel } from "./workspace-layout.js";
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "./ui/empty.js";
import { Button } from "./ui/button.js";
import { useRequest, type Message } from "../lib/useRequest.js";
import {
  WorkspaceContext,
  type Page,
  type Filters,
  emptyFilters,
  titles,
} from "../lib/workspace.js";
import { ReadContext, unavailable } from "../lib/useView.js";
import { Products } from "../pages/Products.js";
import { Purchase } from "../pages/Purchase.js";
import { Sales } from "../pages/Sales.js";
import { Operations } from "../pages/Operations.js";
import { Stock } from "../pages/Stock.js";
import { Counts } from "../pages/Counts.js";
import { Ledger } from "../pages/Ledger.js";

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
      <div role="alert" className="flex flex-col items-center gap-5">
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

const roles: Record<string, string> = {
  warehouse: "仓管员",
  buyer: "采购员",
  manager: "采购经理",
  sales: "销售员",
};
const icons = {
  purchase: ShoppingCart,
  sales: ReceiptText,
  operations: Boxes,
  stock: Warehouse,
  counts: ClipboardCheck,
  ledger: ScrollText,
  products: Package,
};
const pages = {
  purchase: Purchase,
  sales: Sales,
  operations: Operations,
  stock: Stock,
  counts: Counts,
  ledger: Ledger,
  products: Products,
};
const groups: { label: string; icon: typeof Layers3; pages: Page[] }[] = [
  { label: "订单管理", icon: ClipboardList, pages: ["sales", "purchase"] },
  {
    label: "仓库管理",
    icon: Warehouse,
    pages: ["operations", "stock", "counts", "ledger"],
  },
  { label: "基础资料", icon: Layers3, pages: ["products"] },
];

const address = () => location.pathname + location.search + location.hash;

export function Workspace({ session, onSignOut, authClient }: AppProps) {
  const { t } = useI18n();
  const { isWebSocketConnected: connected, connectionCount } =
    useArcubaseConnectionState();
  const can = (permission: string) => session.permissions.includes(permission);
  const allowed = (p: Page) =>
    Object.hasOwn(titles, p) &&
    can((p === "products" ? "product" : p) + ".read");
  const preference = "erp.home." + session.member._id;
  const [preferred, setPreferred] = useState(
    () => localStorage.getItem(preference) as Page | null,
  );
  const [storageError, setStorageError] = useState(false);
  const landing =
    preferred && allowed(preferred) ? preferred : (session.home as Page);
  const home = "/" + landing;
  const [path, setPath] = useState(() =>
    address() === "/" ? home : address(),
  );
  const mcp = path.split(/[?#]/)[0] === "/mcp-connect";
  const [denied, setDenied] = useState(false);
  const [revision, setRevision] = useState(0);
  const [creating, setCreating] = useState(false);
  const [signOutError, setSignOutError] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [saved, setSaved] = useState<Partial<Record<Page, Filters>>>({});
  const deny = useCallback(() => {
    setDenied(true);
    setCreating(false);
    setSaved({});
  }, []);
  const request = useRequest(deny, () => setRevision((v) => v + 1));
  const match = /^\/([a-z]+)(?:\/([A-Za-z0-9_:.-]+))?$/.exec(path);
  const page = match?.[1] as Page;
  const id = match?.[2];
  const bad =
    denied ||
    !allowed(page) ||
    Boolean(
      id && !["products", "purchase", "sales", "operations"].includes(page),
    );
  const Screen = pages[page];
  const filters =
    saved[page] ??
    (page === "purchase" && session.roles.includes("manager")
      ? { ...emptyFilters, filter: "待审批" }
      : emptyFilters);
  const filter = (patch: Partial<Filters>) =>
    setSaved((prev) => ({ ...prev, [page]: { ...filters, ...patch } }));
  const trigger = useRef<HTMLElement | null>(null);
  const restore = () =>
    requestAnimationFrame(() => {
      const node = trigger.current;
      const replacement =
        node instanceof HTMLAnchorElement
          ? Array.from(
              document.querySelectorAll<HTMLAnchorElement>("main .ref"),
            ).find((a) => a.href === node.href)
          : undefined;
      if (node?.isConnected) node.focus({ preventScroll: true });
      else if (replacement) replacement.focus({ preventScroll: true });
      else
        document
          .querySelector<HTMLElement>("main h1")
          ?.focus({ preventScroll: true });
    });
  function go(next: string, note: Message = "", replace = false) {
    if (!id && !creating)
      trigger.current = document.activeElement as HTMLElement;
    if (next !== address())
      history[replace ? "replaceState" : "pushState"](null, "", next);
    setCreating(false);
    setDenied(false);
    request.clear();
    request.setMessage(note);
    setPath(next);
  }
  function close() {
    if (request.busy) return;
    go("/" + page, "", true);
    restore();
  }
  function create() {
    trigger.current = document.activeElement as HTMLElement;
    request.clear();
    setCreating(true);
  }
  useEffect(() => {
    if (address() === "/") history.replaceState(null, "", home);
    function back() {
      if (request.busy) {
        history.pushState(null, "", path);
        return;
      }
      if (address() === "/") history.replaceState(null, "", home);
      setDenied(false);
      setCreating(false);
      request.clear();
      setPath(address());
      if (id || creating) restore();
    }
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [home, path, request.busy, id, creating]);
  async function leave() {
    setSignOutError(false);
    setLeaving(true);
    try {
      await onSignOut();
    } catch {
      setSignOutError(true);
    } finally {
      setLeaving(false);
    }
  }
  if (mcp && new URLSearchParams(location.search).has("request")) {
    return <McpConnect authClient={authClient} member={session.member.name} />;
  }

  const navigation = groups
    .map(({ label, icon, pages }) => ({
      icon,
      label: t(label),
      items: pages.filter(allowed).map((key) => ({
        label: t(titles[key]),
        icon: icons[key],
        href: "/" + key,
      })),
    }))
    .filter(({ items }) => items.length > 0);
  return (
    <AppShell
      brand={session.company}
      subtitle={t("进销存管理")}
      user={session.member.name}
      role={session.roles
        .map((r: string) => roles[r])
        .filter(Boolean)
        .map((role) => t(role))
        .join(" · ")}
      groups={navigation}
      settingsHref="/settings"
      title={
        mcp ? t("MCP与智能体") : path === "/settings" ? t("设置") : undefined
      }
      active={
        mcp
          ? "/mcp-connect"
          : path === "/settings"
            ? path
            : bad
              ? ""
              : "/" + page
      }
      onNavigate={(href) => {
        if (!request.busy) go(href);
      }}
      onLogout={leave}
      logoutDisabled={leaving}
    >
      {leaving && (
        <div role="status" className="flex gap-2 items-center">
          <LoaderCircle className="size-4 animate-spin" />
          {t("正在退出登录…")}
        </div>
      )}
      {signOutError && <div role="alert">{t("退出失败，请重试。")}</div>}
      {mcp ? (
        <McpConnect authClient={authClient} member={session.member.name} />
      ) : path === "/settings" ? (
        <>
          <PageHeader title={t("设置")} />
          <Panel className="space-y-3 p-5">
            <label className="block font-medium" htmlFor="erp-home">
              {t("默认首页")}
            </label>
            <NativeSelect
              id="erp-home"
              value={landing}
              onChange={(event) => {
                const value = event.target.value as Page;
                if (!allowed(value)) return;
                try {
                  localStorage.setItem(preference, value);
                  setPreferred(value);
                  setStorageError(false);
                } catch {
                  setStorageError(true);
                }
              }}
            >
              {navigation.flatMap((group) =>
                group.items.map((item) => (
                  <option key={item.href} value={item.href.slice(1)}>
                    {item.label}
                  </option>
                )),
              )}
            </NativeSelect>
            <p className="text-sm text-muted-foreground">
              {t(
                "仅对当前浏览器的本人账号生效。下次从应用首页进入时打开所选页面。",
              )}
            </p>
            {storageError && (
              <p role="alert">{t("无法保存，请检查浏览器存储权限。")}</p>
            )}
          </Panel>
        </>
      ) : bad ? (
        <Empty>
          <ShieldAlert />
          <EmptyHeader>
            <EmptyTitle>{t(unavailable)}</EmptyTitle>
            <EmptyDescription>
              {t("请核对当前岗位和访问地址。")}
            </EmptyDescription>
          </EmptyHeader>
          <Button onClick={() => go(home, "", true)}>{t("返回工作区")}</Button>
        </Empty>
      ) : (
        <ReadContext.Provider
          value={{ revision, deny, connected, connectionCount }}
        >
          <WorkspaceContext.Provider
            value={{
              page,
              id,
              creating,
              session,
              can,
              filters,
              filter,
              go,
              create,
              close,
              request,
            }}
          >
            <SubscriptionBoundary t={t} key={page}>
              <Screen />
            </SubscriptionBoundary>
          </WorkspaceContext.Provider>
        </ReadContext.Provider>
      )}
    </AppShell>
  );
}
