import { InboxButton } from "./InboxButton.js";
import { UserMenu } from "./UserMenu.js";
import { useI18n } from "../i18n.js";
import {
  useEffect,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { Dialog } from "radix-ui";
import {
  ChevronDown,
  ChevronsLeft,
  Bell,
  Printer,
  ChevronRight,
  Bot,
  PanelLeft,
  Settings,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "./ui/button.js";
import "./workspace-layout.css";

type LinkItem = { label: string; href: string; icon?: LucideIcon };
type MenuItem = LinkItem & { icon: LucideIcon; children?: LinkItem[] };
type ShellProps = {
  brand: string;
  subtitle: string;
  icon: LucideIcon;
  user: string;
  role: string;
  groups: { label: string; items: MenuItem[] }[];
  settingsHref?: string;
  active: string;
  section?: string;
  title?: string;
  onNavigate: (href: string) => void;
  onLogout: () => void;
  logoutDisabled?: boolean;
  headerActions?: ReactNode;
  unread: number;
  mainClassName?: string;
  children: ReactNode;
};

function AppSidebar({
  brand,
  subtitle,
  collapse,
  user,
  role,
  groups,
  settingsHref,
  active,
  onNavigate,
  onLogout,
  logoutDisabled,
  unread,
}: ShellProps & { collapse?: () => void }) {
  const { t } = useI18n();
  const current = groups
    .flatMap((g) => g.items)
    .find((item) =>
      item.children?.some((child) => child.href === active),
    )?.href;
  const [closed, setClosed] = useState<string[]>([]);
  const activeGroup = groups.find((group) =>
    group.items.some((item) => item.href === (current ?? active)),
  )?.items[0]?.href;
  useEffect(() => {
    if (activeGroup)
      setClosed((prev) =>
        prev.includes(activeGroup)
          ? prev.filter((id) => id !== activeGroup)
          : prev,
      );
  }, [active, activeGroup]);
  const [expanded, setExpanded] = useState(current);
  useEffect(() => setExpanded(current), [current, active]);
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
      </a>
    );
  }
  return (
    <>
      <div className="ws-brand">
        <svg className="ws-mark" viewBox="0 0 32 32" aria-hidden="true">
          <path
            fill="currentColor"
            d="M1 26 13 5h7L8 26zm11 0 10-17 9 17h-7l-2.5-5-3 5z"
          />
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
                    setClosed((prev) =>
                      open ? [...prev, id] : prev.filter((key) => key !== id),
                    )
                  }
                >
                  {label}
                  <ChevronDown aria-hidden="true" />
                </button>
                {open && (
                  <div className="ws-items">
                    {items.map((item) => {
                      const Icon = item.icon;
                      const symbol = (
                        <span
                          className="ws-symbol"
                          data-section={item.href.split("/")[1]}
                        >
                          <Icon aria-hidden />
                        </span>
                      );
                      if (!item.children?.length) return link(item, symbol);
                      const open = expanded === item.href;
                      return (
                        <div key={item.href}>
                          <button
                            type="button"
                            aria-expanded={open}
                            data-current={item.href === current}
                            onClick={() =>
                              setExpanded(open ? undefined : item.href)
                            }
                          >
                            {symbol}
                            <span>{item.label}</span>
                            {open ? <ChevronDown /> : <ChevronRight />}
                          </button>
                          {open && (
                            <div className="ws-branches">
                              {item.children.map((child) =>
                                link(
                                  child,
                                  child.icon && <child.icon aria-hidden />,
                                ),
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="ws-group ws-settings">
          {settingsHref &&
            link({ href: settingsHref, label: t("设置") }, <Settings />)}
          {link({ href: "/mcp-connect", label: t("MCP与智能体") }, <Bot />)}
        </div>
      </nav>
      <div className="ws-account">
        <UserMenu
          user={user}
          role={role}
          onLogout={onLogout}
          logoutDisabled={logoutDisabled}
        />
        <InboxButton unread={unread} onOpen={() => onNavigate("/messages")} />
      </div>
    </>
  );
}

export function AppShell(props: ShellProps) {
  const { t } = useI18n();
  const [hidden, setHidden] = useState(false);
  const [mobile, setMobile] = useState(false);
  const { active, groups, onNavigate } = props;
  const group = groups.find((g) =>
    g.items.some(
      (i) => i.href === active || i.children?.some((c) => c.href === active),
    ),
  );
  const item = group?.items.find(
    (i) => i.href === active || i.children?.some((c) => c.href === active),
  );
  const currentChild = item?.children?.find((child) => child.href === active);
  const title = props.title ?? currentChild?.label ?? item?.label;
  const SectionIcon = item?.icon ?? props.icon;
  const CurrentIcon =
    currentChild?.icon ??
    item?.icon ??
    (active === "/settings"
      ? Settings
      : active === "/messages"
        ? Bell
        : active === "/mcp-connect"
          ? Bot
          : Printer);
  const section = props.section ?? group?.label;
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
        <AppSidebar {...props} collapse={() => setHidden(true)} />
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
              <Dialog.Content
                className="ws-side ws-drawer"
                aria-describedby={undefined}
              >
                <Dialog.Title className="sr-only">{t("主导航")}</Dialog.Title>
                <Dialog.Close className="ws-close" aria-label={t("关闭导航")}>
                  <X size={16} />
                </Dialog.Close>
                <AppSidebar
                  {...props}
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
                  {currentChild && <SectionIcon size={16} />}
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
