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
  ChevronRight,
  Layers3,
  ShieldAlert,
  LogOut,
} from "lucide-react";
import type { AppProps } from "../App.js";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarHeader,
  SidebarFooter,
  SidebarTrigger,
  SidebarInset,
  useSidebar,
} from "./ui/sidebar.js";
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "./ui/empty.js";
import { Button } from "./ui/button.js";
import { useRequest } from "../lib/useRequest.js";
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
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div role="alert" className="work items-center">
        连接中断，工作区已暂停。
        <Button onClick={() => this.setState({ failed: false })}>重试</Button>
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
const groups: Record<string, Page[]> = {
  订单管理: ["sales", "purchase"],
  仓库管理: ["operations", "stock", "counts", "ledger"],
  基础资料: ["products"],
};
const address = () => location.pathname + location.search + location.hash;

export function Workspace({ session, onSignOut }: AppProps) {
  const sidebar = useSidebar();
  const { isWebSocketConnected: connected, connectionCount } =
    useArcubaseConnectionState();
  const can = (permission: string) => session.permissions.includes(permission);
  const allowed = (p: Page) =>
    Object.hasOwn(titles, p) &&
    can((p === "products" ? "product" : p) + ".read");
  const home = "/" + session.home;
  const [path, setPath] = useState(() =>
    address() === "/" ? home : address(),
  );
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
  const selected = Object.keys(groups).find((g) => groups[g].includes(page));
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
  function go(next: string, note = "", replace = false) {
    if (!id && !creating)
      trigger.current = document.activeElement as HTMLElement;
    if (next !== address())
      history[replace ? "replaceState" : "pushState"](null, "", next);
    sidebar.setOpenMobile(false);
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
    setLeaving(true);
    try {
      await onSignOut();
    } catch {
      setSignOutError(true);
    } finally {
      setLeaving(false);
    }
  }
  return (
    <>
      <Sidebar>
        <SidebarHeader>
          <div className="flex items-center gap-3 px-3 py-3">
            <span className="logo">
              <Layers3 size={23} />
            </span>
            <div>
              <b className="text-[17px] tracking-tight">{session.company}</b>
              <small>进销存管理</small>
            </div>
          </div>
        </SidebarHeader>
        <SidebarContent>
          {Object.entries(groups).map(
            ([g, items]) =>
              items.some(allowed) && (
                <SidebarGroup key={g}>
                  <SidebarGroupLabel>{g}</SidebarGroupLabel>
                  <SidebarMenu>
                    {items.filter(allowed).map((k) => {
                      const Icon = icons[k];
                      return (
                        <SidebarMenuItem key={k}>
                          <SidebarMenuButton
                            asChild
                            isActive={k === page && !bad}
                          >
                            <a
                              href={"/" + k}
                              onClick={(e) => {
                                e.preventDefault();
                                if (!request.busy) go("/" + k);
                              }}
                            >
                              <Icon />
                              {titles[k]}
                            </a>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      );
                    })}
                  </SidebarMenu>
                </SidebarGroup>
              ),
          )}
        </SidebarContent>
        <SidebarFooter>
          <div className="flex items-center gap-3 border-t py-4 px-2">
            <span className="avatar">{session.member.name[0]}</span>
            <div>
              <b className="text-sm">{session.member.name}</b>
              <small>
                {session.roles
                  .map((r: string) => roles[r])
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </div>
          </div>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset className="min-w-0">
        <header className="top">
          <SidebarTrigger title="切换导航" />
          <div className="crumb">
            {!bad && (
              <>
                <span>{selected}</span>
                <ChevronRight size={14} />
                {titles[page]}
              </>
            )}
          </div>
          <div className="ml-auto flex gap-2 items-center">
            {session.member.name}
            <Button
              size="sm"
              variant="ghost"
              onClick={leave}
              disabled={leaving}
            >
              <LogOut />
              退出登录
            </Button>
          </div>
        </header>
        <main className="work">
          {signOutError && <div role="alert">退出失败，请重试。</div>}
          {bad ? (
            <Empty>
              <ShieldAlert />
              <EmptyHeader>
                <EmptyTitle>{unavailable}</EmptyTitle>
                <EmptyDescription>请核对当前岗位和访问地址。</EmptyDescription>
              </EmptyHeader>
              <Button onClick={() => go(home, "", true)}>返回工作区</Button>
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
                <SubscriptionBoundary key={page}>
                  <Screen />
                </SubscriptionBoundary>
              </WorkspaceContext.Provider>
            </ReadContext.Provider>
          )}
        </main>
      </SidebarInset>
    </>
  );
}
