import type { CrmClients } from "./lib/clients.js";
import React, { useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  Building2,
  CalendarCheck,
  CheckSquare,
  Kanban,
  LogOut,
  Menu,
  Settings,
  Sparkles,
  Users,
  Waves,
  X,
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
import { Badge, Toast } from "./components/ui.js";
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
    "settings",
  ];
  return {
    route: valid.includes(clean) ? clean : "pipeline",
    leadId: null,
    customerId: null,
  };
}

export function App({ clients }: { clients: CrmClients }) {
  const initial = parseLocation();
  const [route, setRoute] = useState<RouteKey>(initial.route);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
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
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const onNotify = useCallback((type: "success" | "error", text: string) => {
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
    setMobileNavOpen(false);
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

  const renderShell = (session: ActiveSession, onSignOut: () => Promise<void>) => {
    const allNavItems: {
      key: RouteKey;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      visible: boolean;
    }[] = [
      { key: "pipeline", label: "销售管道", icon: Kanban, visible: Boolean(session.permissions["crm.lead.read"]?.allowed) },
      { key: "leads", label: "线索", icon: Sparkles, visible: session.useLeads && Boolean(session.permissions["crm.lead.read"]?.allowed) },
      { key: "pool", label: "公海", icon: Waves, visible: Boolean(session.permissions["crm.pool.read"]?.allowed) },
      { key: "customers", label: "客户", icon: Users, visible: Boolean(session.permissions["crm.customer.read"]?.allowed) },
      { key: "activities", label: "我的待办", icon: CalendarCheck, visible: Boolean(session.permissions["crm.activity.read"]?.allowed) },
      { key: "approvals", label: "转移审批", icon: CheckSquare, visible: Boolean(session.permissions["crm.approval.read"]?.allowed) },
      { key: "reports", label: "报表", icon: BarChart3, visible: Boolean(session.permissions["crm.report.read"]?.allowed) },
      {
        key: "settings",
        label: "设置",
        icon: Settings,
        visible: Boolean(
          session.permissions["crm.config.manage"]?.allowed ||
            session.permissions["crm.org.read"]?.allowed ||
            session.permissions["crm.role.manage"]?.allowed,
        ),
      },
    ];
    const navItems = allNavItems.filter((item) => item.visible);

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
      <div className="flex min-h-screen bg-slate-50">
        {/* Desktop Sidebar */}
        <aside className="hidden w-56 shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
          <div className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-4">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <Building2 className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900">Arcubase CRM</p>
              <p className="text-[11px] text-slate-400">{session.member.departmentName}</p>
            </div>
          </div>
          <nav className="flex-1 space-y-1 p-2.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = route === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => navigate(item.key)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition cursor-pointer ${
                    active
                      ? "bg-indigo-50 text-indigo-700"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
          <div className="border-t border-slate-100 p-3">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-medium text-slate-800">{session.member.name}</span>
              <Badge>{session.roles[0]?.name ?? "成员"}</Badge>
            </div>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              退出登录
            </button>
          </div>
        </aside>

        {/* Main Area */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 md:hidden">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMobileNavOpen((v) => !v)}
                className="rounded-md p-1 text-slate-600 hover:bg-slate-100"
              >
                {mobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
              <span className="text-sm font-semibold text-slate-900">Arcubase CRM</span>
            </div>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="text-xs text-slate-500 hover:text-slate-900"
            >
              退出 ({session.member.name})
            </button>
          </header>

          {mobileNavOpen && (
            <nav className="flex flex-wrap gap-1 border-b border-slate-200 bg-white p-2 md:hidden">
              {navItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => navigate(item.key)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                    route === item.key ? "bg-indigo-50 text-indigo-700" : "text-slate-600"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </nav>
          )}

          <main className="flex-1 p-4 md:p-6">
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
            {route === "settings" && <SettingsPage session={session} onNotify={onNotify} />}
          </main>
        </div>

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
      </div>
    );
  };

  return <AuthGate clients={clients} onResetLocalState={resetLocalState}>{renderShell}</AuthGate>;
}
