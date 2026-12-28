import { Button } from "./components/ui/button";
import { useState } from "react";
import {
  Factory,
  LayoutDashboard,
  ShoppingCart,
  PackageCheck,
  ClipboardList,
  Warehouse,
  ShieldCheck,
  Database,
  ChartPie,
  MonitorCog,
  Settings,
  Bell,
  LogOut,
  Menu,
  ChevronDown,
  ChevronRight,
  ScanLine,
  Smartphone,
  UserRound,
  ClipboardCheck,
  Printer,
  PanelLeftClose,
  PanelLeftOpen,
  ArrowLeft,
  type LucideIcon,
} from "lucide-react";
import type { Props } from "./types";
import { has } from "./ui";
import Planning from "./Planning";
import Extras from "./Extras";
import Print from "./Print";
import Orders from "./Orders";
import { Tasks, Report, Scanner } from "./Tasks";
import { Inventory, Reports, Board, Overview } from "./Reports";
import "./index.css";
import Kiosk from "./Kiosk";

const groups: [string, LucideIcon, [string, string][]][] = [
  ["首页", LayoutDashboard, [["/", "工作台"]]],
  ["销售管理", ShoppingCart, [["/sales/orders", "销售订单"]]],
  ["采购管理", PackageCheck, [["/purchase/orders", "采购订单"]]],
  [
    "生产管理",
    ClipboardList,
    [
      ["/production/plans", "生产计划"],
      ["/production/mrp", "需求计算"],
      ["/production/work-orders", "工单"],
      ["/production/tasks", "任务"],
      ["/kiosk", "工控工作站"],
      ["/production/reports", "报工"],
      ["/production/schedule", "排产"],
      ["/production/outsource", "委外"],
    ],
  ],
  [
    "库存管理",
    Warehouse,
    [
      ["/inventory/in", "入库单"],
      ["/inventory/out", "出库单"],
      ["/inventory/ledger", "库存收发明细"],
      ["/inventory/balance", "库存余额"],
      ["/inventory/summary", "进销存汇总"],
      ["/inventory/post", "库存过账"],
    ],
  ],
  [
    "质量管理",
    ShieldCheck,
    [
      ["/quality/inspections", "质检记录"],
      ["/quality/defects", "不良处理"],
    ],
  ],
  [
    "基础数据",
    Database,
    [
      ["/master/items", "产品与物料"],
      ["/master/boms", "物料清单"],
      ["/master/processes", "工序"],
      ["/master/routings", "工艺路线"],
      ["/master/rates", "工价配置"],
      ["/master/lines", "产线与机台"],
      ["/master/defect-reasons", "不良原因"],
      ["/master/partners", "往来单位"],
      ["/master/warehouses", "仓库"],
    ],
  ],
  [
    "报表",
    ChartPie,
    [
      ["/reports/output", "产量统计"],
      ["/reports/performance", "员工绩效"],
      ["/reports/wages", "工资报表"],
      ["/reports/defects/distribution", "不良品项分布"],
      ["/reports/defects/summary", "不良品项汇总"],
      ["/reports/defects/detail", "不良品项明细"],
      ["/reports/production", "生产报表"],
      ["/reports/wip", "在制品报表"],
      ["/reports/attendance", "打卡统计"],
    ],
  ],
  [
    "车间看板",
    MonitorCog,
    [
      ["/board/workshop", "车间大屏"],
      ["/board/machines", "机台使用率"],
    ],
  ],
  [
    "系统配置",
    Settings,
    [
      ["/settings/print", "打印模板"],
      ["/settings", "系统设置"],
      ["/messages", "消息中心"],
    ],
  ],
];
function showLink({ data: d }: Props, url: string) {
  if (
    url === "/messages" ||
    url === "/" ||
    url === "/production/work-orders" ||
    url === "/board/workshop"
  )
    return true;
  if (url === "/kiosk") return has(d, "operator", "supervisor");
  if (url.startsWith("/sales/")) return has(d, "sales", "planner");
  if (url.startsWith("/purchase/")) return has(d, "warehouse", "planner");
  if (url.startsWith("/quality/")) return has(d, "qc", "supervisor");
  if (url === "/inventory/post") return has(d, "warehouse");
  if (url.startsWith("/inventory/"))
    return has(d, "warehouse", "planner", "supervisor", "finance");
  if (url === "/production/outsource")
    return has(d, "warehouse", "planner", "supervisor");
  if (url === "/production/tasks")
    return has(d, "supervisor", "operator", "planner");
  if (url === "/production/reports")
    return has(d, "supervisor", "operator", "finance");
  if (url === "/settings/print" || url === "/production/schedule")
    return has(d, "planner", "supervisor");
  if (url.startsWith("/production/")) return has(d, "planner");
  if (url.startsWith("/reports/") || url === "/board/machines")
    return has(d, "finance", "supervisor");
  return has(d);
}
const mobile: [string, string, LucideIcon][] = [
  ["/m/work-orders", "工单", ClipboardList],
  ["/m/tasks", "任务", ClipboardCheck],
  ["/m/scan", "报工", ScanLine],
  ["/m/board", "看板", LayoutDashboard],
  ["/m/reports", "我的", UserRound],
];
type AppProps = Props & { logout: () => void };
function Route(p: AppProps) {
  const { path } = p;
  if (path.startsWith("/print/") || path === "/settings/print")
    return (
      <Print {...p} orderId={path.startsWith("/print/") ? path.slice(7) : ""} />
    );
  if (
    path.startsWith("/m/work-orders") ||
    path.startsWith("/production/work-orders")
  )
    return <Orders {...p} />;
  if (path === "/m/tasks" || path === "/production/tasks")
    return <Tasks {...p} />;
  if (path === "/m/scan") return <Scanner {...p} />;
  if (path.startsWith("/m/report/") || path === "/m/report")
    return <Report {...p} />;
  if (
    path.startsWith("/reports/") ||
    path.startsWith("/production/reports") ||
    path === "/m/reports"
  )
    return <Reports {...p} />;
  if (path.startsWith("/board/") || path === "/m/board")
    return <Board {...p} />;
  if (path.startsWith("/inventory/") && path !== "/inventory/post")
    return <Inventory {...p} />;
  if (
    [
      "/production/mrp",
      "/production/plans",
      "/production/schedule",
      "/sales/orders",
      "/purchase/orders",
    ].includes(path)
  )
    return <Planning {...p} />;
  if (path === "/") return <Overview {...p} />;
  return <Extras {...p} />;
}
export default function App(props: AppProps) {
  const { path, data: d, logout } = props;
  const [drawer, setDrawer] = useState(false),
    [folded, fold] = useState(false);
  const active = (url: string) =>
    path === url || (url !== "/" && path.startsWith(url + "/"));
  const current = groups.find((g) => g[2].some(([url]) => active(url)));
  const [opened, open] = useState<string | null>(null);
  const go = (to: string) => {
    setDrawer(false);
    open(null);
    props.go(to);
  };
  const content = <Route {...props} go={go} key={path} />;
  const title = current?.[2].find(([url]) => active(url))?.[1] ?? "打印流转卡";
  const unread = d.messages.filter((m) => !m.read).length;
  const bell = (
    <Button
      variant="outline"
      className="icon-btn"
      aria-label="消息中心"
      onClick={() => go("/messages")}
    >
      <Bell />
      {!!unread && <b className="unread">{unread}</b>}
    </Button>
  );
  if (path === "/kiosk") return <Kiosk {...props} key={d.me.id} />;
  if (path.startsWith("/m/")) {
    const order = path.startsWith("/m/work-orders/"),
      report = path.startsWith("/m/report/");
    return (
      <div className="mes phone">
        <header className="phone-head">
          <Button
            variant="outline"
            className="icon-btn"
            aria-label="返回"
            onClick={() =>
              go(
                order
                  ? "/m/work-orders"
                  : report
                    ? "/m/tasks"
                    : "/production/work-orders",
              )
            }
          >
            <ArrowLeft />
          </Button>
          <strong>
            {order
              ? "工单详情"
              : report
                ? "生产报工"
                : path === "/m/reports"
                  ? "我的报工"
                  : path === "/m/tasks"
                    ? "生产任务"
                    : path === "/m/scan"
                      ? "扫码工作站"
                      : path === "/m/board"
                        ? "进度看板"
                        : "全部工单"}
          </strong>
          {bell}
        </header>
        <main>
          {content}
          {path === "/m/reports" && (
            <div className="toolbar apart">
              <Button
                variant="outline"
                onClick={() => go("/production/work-orders")}
              >
                电脑版
              </Button>
              <Button variant="outline" onClick={logout}>
                <LogOut />
                退出登录
              </Button>
            </div>
          )}
        </main>
        <nav className="bottom-nav">
          {mobile.map(([href, label, Icon]) => (
            <Button
              variant="outline"
              className={
                active(href) || (report && label === "报工") ? "active" : ""
              }
              key={href}
              onClick={() => go(href)}
            >
              <Icon />
              {label}
            </Button>
          ))}
        </nav>
      </div>
    );
  }
  return (
    <div
      className={
        "mes desktop" + (drawer ? " drawer-on" : "") + (folded ? " folded" : "")
      }
    >
      {drawer && (
        <Button
          variant="outline"
          className="shade"
          aria-label="关闭菜单"
          onClick={() => setDrawer(false)}
        />
      )}
      <aside>
        <div className="brand">
          <span>
            <Factory />
          </span>
          <strong>
            生产管理系统<small>FACTORY MES</small>
          </strong>
        </div>
        <nav>
          {groups.map(([name, Icon, links]) => {
            const list = links.filter(([url]) => showLink(props, url));
            if (!list.length) return null;
            const selected = current?.[0] === name,
              expanded = opened === null ? selected : opened === name;
            return (
              <div key={name} className={selected ? "selected" : ""}>
                <Button
                  variant="outline"
                  aria-label={name}
                  title={name}
                  aria-expanded={expanded}
                  onClick={() => {
                    if (links.length === 1) go(list[0][0]);
                    else {
                      fold(false);
                      open(expanded && !folded ? "" : name);
                    }
                  }}
                >
                  <Icon />
                  <span>{name}</span>
                  {links.length > 1 &&
                    (expanded ? <ChevronDown /> : <ChevronRight />)}
                </Button>
                {links.length > 1 && expanded && (
                  <div className="subnav">
                    {list.map(([href, label]) => (
                      <Button
                        variant="outline"
                        key={href}
                        className={
                          active(href) &&
                          !(href === "/settings" && path !== href)
                            ? "active"
                            : ""
                        }
                        onClick={() => go(href)}
                      >
                        {label}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
        <div className="account">
          <b>{d.me.name.slice(0, 1)}</b>
          <div>
            {d.me.name}
            <small>{d.settings[0]?.factoryName ?? "生产管理系统"}</small>
          </div>
          <Button
            variant="outline"
            className="icon-btn"
            title="退出登录"
            onClick={logout}
          >
            <LogOut />
          </Button>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <Button
            variant="outline"
            className="icon-btn desktop-fold"
            aria-label="切换侧栏"
            onClick={() => fold(!folded)}
          >
            {folded ? <PanelLeftOpen /> : <PanelLeftClose />}
          </Button>
          <Button
            variant="outline"
            className="icon-btn drawer-trigger"
            aria-label="打开菜单"
            onClick={() => setDrawer(true)}
          >
            <Menu />
          </Button>
          <div className="crumb">
            {current?.[0] ?? "生产管理"}
            <ChevronRight size={14} />
          </div>
          <h1>{title}</h1>
          <div className="shortcuts">
            {has(d, "planner") && (
              <Button variant="outline" onClick={() => go("/settings/print")}>
                <Printer />
                打印模板
              </Button>
            )}
            {has(d, "operator", "supervisor") && (
              <Button variant="outline" onClick={() => go("/kiosk")}>
                <ScanLine />
                工控工作站
              </Button>
            )}
            <Button variant="outline" onClick={() => go("/m/work-orders")}>
              <Smartphone />
              移动端
            </Button>
            {bell}
          </div>
        </header>
        <main>{content}</main>
      </div>
    </div>
  );
}
