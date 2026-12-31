import { useI18n } from "./i18n.js";
import { McpConnect } from "./components/McpConnect.js";
import type { ChamberClients } from "./lib/clients.js";
import { useCallback, useEffect, useState } from "react";
import {
  Building2,
  CalendarDays,
  Handshake,
  Home,
  LifeBuoy,
  MessageSquare,
  Settings,
  Users,
  UserRound,
  ClipboardCheck,
  Bot,
  type LucideIcon,
} from "lucide-react";
import { AuthGate, type ActiveSession } from "./components/AuthGate.js";
import { AppShell } from "./components/workspace-layout.js";
import { roleLabel } from "./lib/format.js";
import { Toast, type ToastText } from "./components/ui.js";
import { HomePage } from "./pages/HomePage.js";
import { ListingsPage } from "./pages/ListingsPage.js";
import { HelpPage } from "./pages/HelpPage.js";
import { EventsPage } from "./pages/EventsPage.js";
import { DirectoryPage } from "./pages/DirectoryPage.js";
import { MessagesPage } from "./pages/MessagesPage.js";
import { MinePage } from "./pages/MinePage.js";
import { AdminPage } from "./pages/AdminPage.js";

type RouteKey =
  | "home"
  | "listings"
  | "help"
  | "events"
  | "directory"
  | "messages"
  | "mine"
  | "admin"
  | "mcp-connect";

function parseRoute(): RouteKey {
  const clean = window.location.pathname.replace(/^\/+/, "") as RouteKey;
  const valid: RouteKey[] = [
    "home",
    "listings",
    "help",
    "events",
    "directory",
    "messages",
    "mine",
    "admin",
    "mcp-connect",
  ];
  return valid.includes(clean) ? clean : "home";
}

export function App({ clients }: { clients: ChamberClients }) {
  const { t } = useI18n();
  const [route, setRoute] = useState<RouteKey>(parseRoute());
  const [toast, setToast] = useState<{ type: "success" | "error"; text: ToastText } | null>(null);

  const onNotify = useCallback((type: "success" | "error", text: ToastText) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(parseRoute());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function navigate(href: string) {
    const next = (href.replace(/^\/+/, "") || "home") as RouteKey;
    window.history.pushState({}, "", next === "home" ? "/" : "/" + next);
    setRoute(next);
  }

  return (
    <AuthGate clients={clients} onResetLocalState={() => setToast(null)}>
      {(session, onSignOut, signingOut) => {
        const canAdmin = Boolean(session.permissions["chamber.admin.read"]?.allowed);
        const groups: {
          label: string;
          icon: LucideIcon;
          items: { label: string; href: string; icon: LucideIcon }[];
        }[] = [
          {
            label: "服务",
            icon: Home,
            items: [
              { label: "工作台", href: "/home", icon: Home },
              { label: "供需对接", href: "/listings", icon: Handshake },
              { label: "求助", href: "/help", icon: LifeBuoy },
              { label: "活动", href: "/events", icon: CalendarDays },
              { label: "通讯录", href: "/directory", icon: Users },
              { label: "消息", href: "/messages", icon: MessageSquare },
              { label: "我的", href: "/mine", icon: UserRound },
            ],
          },
        ];
        if (canAdmin) {
          groups.push({
            label: "管理",
            icon: ClipboardCheck,
            items: [
              { label: "管理后台", href: "/admin", icon: Settings },
              { label: "MCP 授权", href: "/mcp-connect", icon: Bot },
            ],
          });
        }
        const role = session.roles[0] ? roleLabel(session.roles[0], t) : t("会员");
        return (
          <AppShell
            brand="商会协会服务平台"
            subtitle="会员服务"
            session={session as never}
            user={session.profile?.realName ?? session.member.name}
            role={role}
            groups={groups}
            settingsHref={canAdmin ? "/admin" : "/mine"}
            active={route === "home" ? "/home" : "/" + route}
            title={
              {
                home: "工作台",
                listings: "供需对接",
                help: "求助",
                events: "活动",
                directory: "通讯录",
                messages: "消息",
                mine: "我的",
                admin: "管理后台",
                "mcp-connect": "MCP",
              }[route]
            }
            onNavigate={navigate}
            onLogout={() => void onSignOut()}
            logoutDisabled={signingOut}
          >
            {route === "home" && <HomePage onNavigate={navigate} onNotify={onNotify} />}
            {route === "listings" && <ListingsPage session={session} onNotify={onNotify} />}
            {route === "help" && <HelpPage session={session} onNotify={onNotify} />}
            {route === "events" && <EventsPage session={session} onNotify={onNotify} />}
            {route === "directory" && <DirectoryPage session={session} onNotify={onNotify} />}
            {route === "messages" && <MessagesPage session={session} onNotify={onNotify} />}
            {route === "mine" && <MinePage session={session} onNotify={onNotify} />}
            {route === "admin" && canAdmin && <AdminPage session={session} onNotify={onNotify} />}
            {route === "mcp-connect" && <McpConnect authClient={clients.authClient} member={session.member.name} />}
            <Toast toast={toast} onDismiss={() => setToast(null)} />
          </AppShell>
        );
      }}
    </AuthGate>
  );
}
