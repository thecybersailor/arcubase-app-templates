import { InboxButton } from "./components/InboxButton.js";
import { UserMenu } from "./components/UserMenu.js";
import { useI18n } from "./i18n";
import { Button } from "./components/ui/button";
import { McpConnect } from "./components/McpConnect";
import { AppShell } from "./components/workspace-layout";
import {
  Factory,
  Calculator,
  CalendarDays,
  ClipboardPenLine,
  FileText,
  Handshake,
  PackagePlus,
  PackageMinus,
  ArrowRightLeft,
  Boxes,
  BookCheck,
  ChartColumn,
  ListChecks,
  TriangleAlert,
  Package,
  Network,
  Workflow,
  Route as RouteIcon,
  Coins,
  Cog,
  CircleAlert,
  ContactRound,
  MapPin,
  ChartNoAxesCombined,
  UsersRound,
  Banknote,
  ChartBar,
  ListFilter,
  Timer,
  Monitor,
  Clock,
  LayoutDashboard,
  ShoppingCart,
  PackageCheck,
  ClipboardList,
  Warehouse,
  ShieldCheck,
  Database,
  ChartPie,
  MonitorCog,
  Printer,
  ScanLine,
  Smartphone,
  ClipboardCheck,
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

type NavGroup = [string, LucideIcon, [string, string, LucideIcon?][]];
const sections: [string, NavGroup[]][] = [
  [
    "业务管理",
    [
      ["首页", LayoutDashboard, [["/", "工作台"]]],
      ["销售管理", ShoppingCart, [["/sales/orders", "销售订单"]]],
      ["采购管理", PackageCheck, [["/purchase/orders", "采购订单"]]],
      [
        "生产管理",
        ClipboardList,
        [
          ["/production/plans", "生产计划", CalendarDays],
          ["/production/mrp", "需求计算", Calculator],
          ["/production/work-orders", "工单", FileText],
          ["/production/tasks", "任务", ListChecks],
          ["/kiosk", "工控工作站", MonitorCog],
          ["/production/reports", "报工", ClipboardPenLine],
          ["/production/schedule", "排产", Clock],
          ["/production/outsource", "委外", Handshake],
        ],
      ],
      [
        "库存管理",
        Warehouse,
        [
          ["/inventory/in", "入库单", PackagePlus],
          ["/inventory/out", "出库单", PackageMinus],
          ["/inventory/ledger", "库存收发明细", ArrowRightLeft],
          ["/inventory/balance", "库存余额", Boxes],
          ["/inventory/summary", "进销存汇总", ChartColumn],
          ["/inventory/post", "库存过账", BookCheck],
        ],
      ],
      [
        "质量管理",
        ShieldCheck,
        [
          ["/quality/inspections", "质检记录", ClipboardCheck],
          ["/quality/defects", "不良处理", TriangleAlert],
        ],
      ],
    ],
  ],
  [
    "数据与系统",
    [
      [
        "基础数据",
        Database,
        [
          ["/master/items", "产品与物料", Package],
          ["/master/boms", "物料清单", Network],
          ["/master/processes", "工序", Workflow],
          ["/master/routings", "工艺路线", RouteIcon],
          ["/master/rates", "工价配置", Coins],
          ["/master/lines", "产线与机台", Cog],
          ["/master/defect-reasons", "不良原因", CircleAlert],
          ["/master/partners", "往来单位", ContactRound],
          ["/master/warehouses", "仓库", MapPin],
        ],
      ],
      [
        "报表",
        ChartPie,
        [
          ["/reports/output", "产量统计", ChartNoAxesCombined],
          ["/reports/performance", "员工绩效", UsersRound],
          ["/reports/wages", "工资报表", Banknote],
          ["/reports/defects/distribution", "不良品项分布", ChartPie],
          ["/reports/defects/summary", "不良品项汇总", ChartBar],
          ["/reports/defects/detail", "不良品项明细", ListFilter],
          ["/reports/production", "生产报表", Factory],
          ["/reports/wip", "在制品报表", Boxes],
          ["/reports/attendance", "工序作业记录", Timer],
        ],
      ],
      [
        "车间看板",
        MonitorCog,
        [
          ["/board/workshop", "车间大屏", Monitor],
          ["/board/machines", "机台报工时长", Clock],
        ],
      ],
      ["打印模板", Printer, [["/settings/print", "打印模板"]]],
    ],
  ],
];
const groups = sections.flatMap(([, section]) => section);
function showLink({ data: d }: Props, url: string) {
  if (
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
];
type AppProps = Props & { logout: () => void };
function Route(p: AppProps & { title: string }) {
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
export default function App(
  props: AppProps & {
    authClient: import("./lib/clients").MesClients["authClient"];
  },
) {
  const { t: tr } = useI18n();

  const { authClient, ...workspace } = props;
  const { path, data: d, logout } = workspace;
  const mcp = path === "/mcp-connect";
  if (mcp && new URLSearchParams(location.search).has("request")) {
    return <McpConnect authClient={authClient} member={d.me.name} />;
  }

  const go = props.go;
  const active = (url: string) =>
    path === url || (url !== "/" && path.startsWith(url + "/"));
  const current = groups.find((g) => g[2].some(([url]) => active(url)));
  const [href, title] = current?.[2].find(([url]) => active(url)) ?? [
    path,
    mcp
      ? tr("MCP与智能体")
      : path === "/settings"
        ? tr("设置")
        : path === "/messages"
          ? tr("消息中心")
          : tr("打印流转卡"),
  ];
  const content = mcp ? (
    <McpConnect authClient={authClient} member={d.me.name} />
  ) : (
    <Route {...workspace} title={tr(title)} key={path} />
  );
  if (path === "/kiosk") return <Kiosk {...workspace} key={d.me.id} />;
  if (path.startsWith("/m/")) {
    const order = path.startsWith("/m/work-orders/"),
      report = path.startsWith("/m/report/");
    return (
      <div className="mes phone">
        <header className="phone-head">
          <Button
            variant="outline"
            className="icon-btn"
            aria-label={tr("返回")}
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
              ? tr("工单详情")
              : report
                ? tr("生产报工")
                : path === "/m/reports"
                  ? tr("我的报工")
                  : path === "/m/tasks"
                    ? tr("生产任务")
                    : path === "/m/scan"
                      ? tr("扫码工作站")
                      : path === "/m/board"
                        ? tr("进度看板")
                        : tr("全部工单")}
          </strong>
        </header>
        <main>
          {content}
          {path === "/m/reports" && (
            <div className="toolbar apart">
              <Button
                variant="outline"
                onClick={() => go("/production/work-orders")}
              >
                {tr("电脑版")}
              </Button>
            </div>
          )}
        </main>
        <nav className="bottom-nav">
          <UserMenu
            user={d.me.name}
            className="ws-user"
            onLogout={logout}
            onReports={() => go("/m/reports")}
          />
          <InboxButton unread={d.unreadCount} onOpen={() => go("/messages")} />
          {mobile.map(([href, label, Icon]) => (
            <Button
              variant="outline"
              className={
                active(href) || (report && label === "报工") ? "active" : ""
              }
              data-scan={href === "/m/scan"}
              key={href}
              onClick={() => go(href)}
            >
              <Icon />
              {tr(label)}
            </Button>
          ))}
        </nav>
      </div>
    );
  }
  const navigation = sections
    .map(([label, section]) => ({
      label: tr(label),
      items: section.flatMap(([name, icon, links]) => {
        const children = links
          .filter(([url]) => showLink(props, url))
          .map(([href, label, childIcon]) => ({
            href,
            label: tr(label),
            icon: childIcon ?? icon,
          }));
        if (!children.length) return [];
        return [
          {
            label: tr(name),
            icon,
            href: children[0].href,
            children: links.length > 1 ? children : undefined,
          },
        ];
      }),
    }))
    .filter((group) => group.items.length);
  const special =
    path.startsWith("/board/") ||
    path.startsWith("/print/") ||
    path === "/settings/print";
  return (
    <AppShell
      brand={tr("生产管理系统")}
      subtitle="FACTORY MES"
      icon={Factory}
      user={d.me.name}
      role={d.settings[0]?.factoryName ?? tr("生产管理系统")}
      groups={navigation}
      unread={d.unreadCount}
      settingsHref={has(d) ? "/settings" : undefined}
      active={href}
      onNavigate={go}
      onLogout={logout}
      section={
        current
          ? tr(current[0])
          : mcp || path === "/settings" || path === "/messages"
            ? tr("系统")
            : tr("生产管理")
      }
      title={tr(title)}
      mainClassName={special ? "mes mes-special" : "mes mes-admin"}
      headerActions={
        <div className="mes-shortcuts">
          <Button variant="outline" onClick={() => go("/m/work-orders")}>
            <Smartphone />
            <span>{tr("移动端")}</span>
          </Button>
        </div>
      }
    >
      {content}
    </AppShell>
  );
}
