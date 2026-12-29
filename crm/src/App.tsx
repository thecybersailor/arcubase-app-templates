import { useI18n } from "./i18n.js";
import { McpConnect } from "./components/McpConnect.js";
import type { CrmClients } from "./lib/clients.js";
import { useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  ChartNoAxesCombined,
  BriefcaseBusiness,
  UsersRound,
  CalendarCheck,
  CheckSquare,
  type LucideIcon,
  Kanban,
  Settings,
  Bot,
  Sparkles,
  Users,
  Waves,
} from "lucide-react";
import type { Id } from "../arcubase/_generated/dataModel.js";
import { AuthGate, type ActiveSession } from "./components/AuthGate.js";
import { CustomerDrawer } from "./components/CustomerDrawer.js";
import { LeadDrawer } from "./components/LeadDrawer.js";
import {
  ConvertLeadModal,
  CreateCustomerModal,
  CreateLeadModal,
  MarkLostModal,
  TransferModal,
} from "./components/Modals.js";
import { AppShell } from "./components/workspace-layout.js";
import { roleLabel } from "./lib/format.js";
import { Toast, type ToastText } from "./components/ui.js";
import { ActivitiesPage } from "./pages/ActivitiesPage.js";
import { ApprovalsPage } from "./pages/ApprovalsPage.js";
import { CustomersPage } from "./pages/CustomersPage.js";
import { LeadsPage } from "./pages/LeadsPage.js";
import { PipelinePage } from "./pages/PipelinePage.js";
import { PoolPage } from "./pages/PoolPage.js";
import { ReportsPage } from "./pages/ReportsPage.js";
import { SettingsPage } from "./pages/SettingsPage.js";

type RouteKey =
  | "pipeline"
  | "leads"
  | "pool"
  | "customers"
  | "activities"
  | "approvals"
  | "reports"
  | "mcp-connect"
  | "settings";

function parseLocation(): {
  route: RouteKey;
  leadId: Id<"leads"> | null;
  customerId: Id<"customers"> | null;
} {
  const path = window.location.pathname;
  const leadMatch = path.match(/^\/leads\/([^/]+)$/);
  if (leadMatch) {
    return { route: "pipeline", leadId: leadMatch[1] as Id<"leads">, customerId: null };
  }
  const custMatch = path.match(/^\/customers\/([^/]+)$/);
  if (custMatch) {
    return { route: "customers", leadId: null, customerId: custMatch[1] as Id<"customers"> };
  }
  const clean = path.replace(/^\/+/, "") as RouteKey;
  const valid: RouteKey[] = [
    "pipeline",
    "leads",
    "pool",
    "customers",
    "activities",
    "approvals",
    "reports",
    "mcp-connect",
    "settings",
  ];
  return {
    route: valid.includes(clean) ? clean : "pipeline",
    leadId: null,
    customerId: null,
  };
}

export function App({ clients }: { clients: CrmClients }) {
  const { t } = useI18n();
  const initial = parseLocation();
  const [route, setRoute] = useState<RouteKey>(initial.route);
  const [activeLeadId, setActiveLeadId] = useState<Id<"leads"> | null>(initial.leadId);
  const [activeCustomerId, setActiveCustomerId] = useState<Id<"customers"> | null>(
    initial.customerId,
  );
  const [createLeadType, setCreateLeadType] = useState<"lead" | "opportunity" | null>(null);
  const [createCustomerOpen, setCreateCustomerOpen] = useState(false);
  const [convertLeadId, setConvertLeadId] = useState<Id<"leads"> | null>(null);
  const [lostLeadId, setLostLeadId] = useState<Id<"leads"> | null>(null);
  const [transferTarget, setTransferTarget] = useState<{
    targetType: "lead" | "customer";
    targetId: string;
    targetName: string;
    fromMemberId: string;
    mode: "request" | "direct";
  } | null>(null);
  const [toast, setToast] = useState<{ type: "success" | "error"; text: ToastText } | null>(null);

  const onNotify = useCallback((type: "success" | "error", text: ToastText) => {
    setToast({ type, text });
  }, []);

  const resetLocalState = useCallback(() => {
    setActiveLeadId(null);
    setActiveCustomerId(null);
    setCreateLeadType(null);
    setCreateCustomerOpen(false);
    setConvertLeadId(null);
    setLostLeadId(null);
    setTransferTarget(null);
    setRoute("pipeline");
  }, []);

  const navigate = useCallback((next: RouteKey) => {
    setRoute(next);
    window.history.pushState(null, "", `/${next}`);
  }, []);

  useEffect(() => {
    const onPop = () => {
      const parsed = parseLocation();
      setRoute(parsed.route);
      setActiveLeadId(parsed.leadId);
      setActiveCustomerId(parsed.customerId);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const renderShell = (
    session: ActiveSession,
    onSignOut: () => Promise<void>,
    signingOut: boolean,
  ) => {
    const allNavItems: {
      key: RouteKey;
      label: string;
      icon: LucideIcon;
      visible: boolean;
    }[] = [
      {
        key: "pipeline",
        label: t("销售管道"),
        icon: Kanban,
        visible: Boolean(session.permissions["crm.lead.read"]?.allowed),
      },
      {
        key: "leads",
        label: t("线索"),
        icon: Sparkles,
        visible: session.useLeads && Boolean(session.permissions["crm.lead.read"]?.allowed),
      },
      {
        key: "pool",
        label: t("公海"),
        icon: Waves,
        visible: Boolean(session.permissions["crm.pool.read"]?.allowed),
      },
      {
        key: "customers",
        label: t("客户"),
        icon: Users,
        visible: Boolean(session.permissions["crm.customer.read"]?.allowed),
      },
      {
        key: "activities",
        label: t("我的待办"),
        icon: CalendarCheck,
        visible: Boolean(session.permissions["crm.activity.read"]?.allowed),
      },
      {
        key: "approvals",
        label: t("转移审批"),
        icon: CheckSquare,
        visible: Boolean(session.permissions["crm.approval.read"]?.allowed),
      },
      {
        key: "reports",
        label: t("报表"),
        icon: BarChart3,
        visible: Boolean(session.permissions["crm.report.read"]?.allowed),
      },
      { key: "mcp-connect", label: t("MCP与智能体"), icon: Bot, visible: true },
      {
        key: "settings",
        label: t("设置"),
        icon: Settings,
        visible: Boolean(
          session.permissions["crm.config.manage"]?.allowed ||
            session.permissions["crm.org.read"]?.allowed ||
            session.permissions["crm.role.manage"]?.allowed,
        ),
      },
    ];
    const groups = [
      {
        label: t("销售管理"),
        icon: BriefcaseBusiness,
        routes: ["pipeline", "leads", "pool", "customers"],
      },
      { label: t("团队协作"), icon: UsersRound, routes: ["activities", "approvals"] },
      { label: t("分析与管理"), icon: ChartNoAxesCombined, routes: ["reports"] },
    ];
    if (route === "mcp-connect" && new URLSearchParams(location.search).has("request")) {
      return <McpConnect authClient={clients.authClient} member={session.member.name} />;
    }

    const current = allNavItems.find((item) => item.key === route);
    const navigation = groups
      .map(({ label, routes, icon }) => ({
        label,
        icon,
        items: allNavItems
          .filter((item) => item.visible && routes.includes(item.key))
          .map(({ key, label, icon }) => ({ href: `/${key}`, label, icon })),
      }))
      .filter((group) => group.items.length > 0);

    const openLead = (id: Id<"leads">) => {
      setActiveCustomerId(null);
      setActiveLeadId(id);
      window.history.pushState(null, "", `/leads/${id}`);
    };

    const openCustomer = (id: Id<"customers">) => {
      setActiveLeadId(null);
      setActiveCustomerId(id);
      window.history.pushState(null, "", `/customers/${id}`);
    };

    return (
      <>
        <AppShell
          brand="Arcubase CRM"
          subtitle={session.member.departmentName}
          session={session}
          user={session.member.name}
          role={session.roles[0] ? roleLabel(session.roles[0], t) : t("成员")}
          groups={navigation}
          settingsHref={
            allNavItems.some((item) => item.key === "settings" && item.visible)
              ? "/settings"
              : undefined
          }
          active={`/${route}`}
          section={groups.find((group) => group.routes.includes(route))?.label}
          title={current?.label}
          onNavigate={(href) => {
            const next = allNavItems.find((item) => item.visible && `/${item.key}` === href);
            if (next) navigate(next.key);
          }}
          logoutDisabled={signingOut}
          onLogout={() => void onSignOut()}
        >
          {route === "pipeline" && (
            <PipelinePage
              session={session}
              onOpenLead={openLead}
              onOpenCreate={() => setCreateLeadType("opportunity")}
              onNotify={onNotify}
            />
          )}
          {route === "leads" && (
            <LeadsPage
              session={session}
              onOpenLead={openLead}
              onOpenCreate={() => setCreateLeadType("lead")}
              onOpenConvert={(id) => setConvertLeadId(id)}
            />
          )}
          {route === "pool" && <PoolPage session={session} onNotify={onNotify} />}
          {route === "customers" && (
            <CustomersPage
              session={session}
              onOpenCustomer={openCustomer}
              onOpenCreate={() => setCreateCustomerOpen(true)}
            />
          )}
          {route === "activities" && (
            <ActivitiesPage
              session={session}
              onOpenLead={openLead}
              onOpenCustomer={openCustomer}
              onNotify={onNotify}
            />
          )}
          {route === "approvals" && <ApprovalsPage session={session} onNotify={onNotify} />}
          {route === "reports" && <ReportsPage session={session} />}
          {route === "mcp-connect" && (
            <McpConnect authClient={clients.authClient} member={session.member.name} />
          )}
          {route === "settings" && <SettingsPage session={session} onNotify={onNotify} />}
        </AppShell>

        <LeadDrawer
          leadId={activeLeadId}
          session={session}
          onClose={() => {
            setActiveLeadId(null);
            window.history.pushState(null, "", `/${route}`);
          }}
          onNotify={onNotify}
          onOpenConvert={(id) => setConvertLeadId(id)}
          onOpenLost={(id) => setLostLeadId(id)}
          onOpenTransfer={(target) => setTransferTarget(target)}
          onOpenCustomer={openCustomer}
        />

        <CustomerDrawer
          customerId={activeCustomerId}
          session={session}
          onClose={() => {
            setActiveCustomerId(null);
            window.history.pushState(null, "", `/${route}`);
          }}
          onNotify={onNotify}
          onOpenLead={openLead}
          onOpenTransfer={(target) => setTransferTarget(target)}
        />

        <CreateLeadModal
          key={createLeadType ?? "create-closed"}
          open={createLeadType !== null}
          defaultType={createLeadType ?? "opportunity"}
          onClose={() => setCreateLeadType(null)}
          onNotify={onNotify}
        />
        <CreateCustomerModal
          open={createCustomerOpen}
          onClose={() => setCreateCustomerOpen(false)}
          onNotify={onNotify}
        />
        <ConvertLeadModal
          key={convertLeadId ?? "convert-closed"}
          leadId={convertLeadId}
          onClose={() => setConvertLeadId(null)}
          onNotify={onNotify}
        />
        <MarkLostModal
          leadId={lostLeadId}
          onClose={() => setLostLeadId(null)}
          onNotify={onNotify}
        />
        <TransferModal
          target={transferTarget}
          onClose={() => setTransferTarget(null)}
          onNotify={onNotify}
        />
        <Toast toast={toast} onDismiss={() => setToast(null)} />
      </>
    );
  };

  return (
    <AuthGate clients={clients} onResetLocalState={resetLocalState}>
      {renderShell}
    </AuthGate>
  );
}
