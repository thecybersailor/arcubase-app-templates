import { UserMenu } from "./UserMenu.js";
import { useI18n } from "../i18n.js";
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { useQuery } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import type { ActiveSession } from "./AuthGate.js";
import { Dialog } from "radix-ui";
import {
  ChevronDown,
  ChevronRight,
  Bot,
  PanelLeft,
  ChevronsLeft,
  Settings,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "./ui/button.js";
import "./workspace-layout.css";

type LinkItem = { label: string; href: string };
type MenuItem = LinkItem & { icon: LucideIcon };
type ShellProps = {
  brand: string;
  subtitle: string;
  session: ActiveSession;
  user: string;
  role: string;
  groups: { label: string; icon: LucideIcon; items: MenuItem[] }[];
  settingsHref?: string;
  active: string;
  section?: string;
  title?: string;
  onNavigate: (href: string) => void;
  onLogout: () => void;
  logoutDisabled?: boolean;
  headerActions?: ReactNode;
  mainClassName?: string;
  children: ReactNode;
};

function AppSidebar({
  brand,
  subtitle,
  collapse,
  counts,
  user,
  role,
  groups,
  settingsHref,
  active,
  onNavigate,
  onLogout,
  logoutDisabled,
}: ShellProps & { collapse?: () => void; counts: Record<string, number | undefined> }) {
  const { t } = useI18n();
  const [closed, setClosed] = useState<string[]>([]);
  const activeGroup = groups.find((group) => group.items.some((item) => item.href === active))
    ?.items[0]?.href;
  useEffect(() => {
    if (activeGroup)
      setClosed((prev) =>
        prev.includes(activeGroup) ? prev.filter((key) => key !== activeGroup) : prev,
      );
  }, [active, activeGroup]);
  function link({ label, href }: LinkItem, icon?: ReactNode) {
    return (
      <a
        key={href}
        href={href}
        aria-current={active === href ? "page" : undefined}
        onClick={(event) => {
          if (
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey ||
            (href === "/mcp-connect" && active === href && location.search)
          )
            return;
          event.preventDefault();
          onNavigate(href);
        }}
      >
        {icon}
        <span>{label}</span>
        {counts[href] !== undefined && <span className="ws-count">{counts[href]}</span>}
      </a>
    );
  }
  return (
    <>
      <div className="ws-brand">
        <svg className="ws-mark" viewBox="0 0 32 32" aria-hidden="true">
          <path fill="currentColor" d="M1 26 13 5h7L8 26zm11 0 10-17 9 17h-7l-2.5-5-3 5z" />
        </svg>
        <div>
          <strong>{brand}</strong>
          <small>{subtitle}</small>
        </div>
        {collapse && (
          <button
            type="button"
            className="ws-fold"
            aria-label={t("切换导航")}
            aria-expanded
            onClick={collapse}
          >
            <ChevronsLeft size={16} />
          </button>
        )}
      </div>
      <nav aria-label={t("主导航")}>
        <div className="ws-scroll">
          {groups.map(({ label, items }) => {
            const id = items[0].href;
            const open = !closed.includes(id);
            return (
              <div key={id} className="ws-group">
                <button
                  type="button"
                  aria-expanded={open}
                  className="ws-group-title"
                  onClick={() =>
                    setClosed((prev) => (open ? [...prev, id] : prev.filter((key) => key !== id)))
                  }
                >
                  {label}
                  <ChevronDown aria-hidden="true" />
                </button>
                {open && (
                  <div className="ws-branches">
                    {items.map((item) =>
                      link(
                        item,
                        <span className="ws-symbol">
                          <item.icon aria-hidden="true" />
                        </span>,
                      ),
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="ws-group ws-settings">
          {settingsHref && link({ href: settingsHref, label: t("设置") }, <Settings />)}
          {link({ href: "/mcp-connect", label: t("MCP与智能体") }, <Bot />)}
        </div>
      </nav>
      <UserMenu user={user} role={role} onLogout={onLogout} logoutDisabled={logoutDisabled} />
    </>
  );
}

export function AppShell(props: ShellProps) {
  const { t } = useI18n();
  const [hidden, setHidden] = useState(false);
  const [mobile, setMobile] = useState(false);
  const { active, groups, onNavigate } = props;
  const group = groups.find((g) => g.items.some((i) => i.href === active));
  const item = group?.items.find((i) => i.href === active);
  const title = props.title ?? item?.label;
  const section = props.section ?? group?.label;
  const CurrentIcon = item?.icon ?? (active === "/settings" ? Settings : Bot);
  const { permissions, member } = props.session;
  const tasks = useQuery(
    api.activities.list,
    permissions["crm.activity.read"]?.allowed
      ? { onlyPending: true, assigneeMemberId: member._id }
      : "skip",
  );
  const inbox = useQuery(
    api.transfers.listInbox,
    permissions["crm.approval.read"]?.allowed ? {} : "skip",
  );
  const counts = { "/activities": tasks?.length, "/approvals": inbox?.pendingForMe.length };
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 768px)");
    const close = () => {
      if (desktop.matches) setMobile(false);
    };
    desktop.addEventListener("change", close);
    return () => desktop.removeEventListener("change", close);
  }, []);
  return (
    <div className="ws-shell" data-collapsed={hidden}>
      <aside className="ws-side">
        <AppSidebar {...props} counts={counts} collapse={() => setHidden(true)} />
      </aside>
      <div className="ws-inset">
        <header className="top ws-top">
          {hidden && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="ws-desktop"
              aria-label={t("切换导航")}
              aria-expanded={!hidden}
              onClick={() => setHidden(!hidden)}
            >
              <PanelLeft />
            </Button>
          )}
          <Dialog.Root open={mobile} onOpenChange={setMobile}>
            <Dialog.Trigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="ws-mobile"
                aria-label={t("切换导航")}
              >
                <PanelLeft />
              </Button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="ws-overlay" />
              <Dialog.Content className="ws-side ws-drawer" aria-describedby={undefined}>
                <Dialog.Title className="sr-only">{t("主导航")}</Dialog.Title>
                <Dialog.Close className="ws-close" aria-label={t("关闭导航")}>
                  <X size={16} />
                </Dialog.Close>
                <AppSidebar
                  {...props}
                  counts={counts}
                  onLogout={() => {
                    setMobile(false);
                    props.onLogout();
                  }}
                  onNavigate={(href) => {
                    setMobile(false);
                    onNavigate(href);
                  }}
                />
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
          <div className="ws-crumb">
            {section && section !== title && (
              <>
                <span>
                  {group && <group.icon size={16} />}
                  {section}
                </span>
                <ChevronRight size={13} />
              </>
            )}
            <strong>
              <CurrentIcon size={16} />
              {title}
            </strong>
          </div>
          {props.headerActions}
        </header>
        <div className={props.mainClassName}>
          <main className="ws-page">{props.children}</main>
        </div>
      </div>
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="ws-heading">
      <div>
        <h1 tabIndex={-1}>{title}</h1>
        {description && <div className="ws-description">{description}</div>}
      </div>
      {actions && <div className="ws-actions">{actions}</div>}
    </div>
  );
}

type BlockProps = ComponentProps<"div">;
export function Panel({ className = "", ...props }: BlockProps) {
  return <div className={"ws-panel " + className} {...props} />;
}
export function Toolbar({ className = "", ...props }: BlockProps) {
  return <div className={"ws-tools " + className} {...props} />;
}
export function MetricTray({ className = "", ...props }: BlockProps) {
  return <div className={"ws-metrics " + className} {...props} />;
}
