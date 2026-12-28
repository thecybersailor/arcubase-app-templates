import {
  useEffect,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { Dialog, DropdownMenu } from "radix-ui";
import {
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  LogOut,
  Bot,
  PanelLeft,
  Settings,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "./ui/button.js";
import "./workspace-layout.css";

type LinkItem = { label: string; href: string };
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
  mainClassName?: string;
  children: ReactNode;
};

function AppSidebar({
  brand,
  subtitle,
  icon: Logo,
  user,
  role,
  groups,
  settingsHref,
  active,
  onNavigate,
  onLogout,
  logoutDisabled,
}: ShellProps) {
  const current = groups
    .flatMap((g) => g.items)
    .find((item) =>
      item.children?.some((child) => child.href === active),
    )?.href;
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
        <span>
          <Logo size={18} />
        </span>
        <div>
          <strong>{brand}</strong>
          <small>{subtitle}</small>
        </div>
      </div>
      <nav aria-label="主导航">
        <div className="ws-scroll">
          {groups.map(
            ({ label, items }) =>
              items.length > 0 && (
                <div key={label} className="ws-group">
                  <p>{label}</p>
                  {items.map((item) => {
                    const Icon = item.icon;
                    if (!item.children?.length) return link(item, <Icon />);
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
                          <Icon />
                          <span>{item.label}</span>
                          {open ? <ChevronDown /> : <ChevronRight />}
                        </button>
                        {open && (
                          <div className="ws-sub">
                            {item.children.map((child) => link(child))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ),
          )}
        </div>
        <div className="ws-group ws-settings">
          {settingsHref &&
            link({ href: settingsHref, label: "设置" }, <Settings />)}
          {link({ href: "/mcp-connect", label: "MCP与智能体" }, <Bot />)}
        </div>
      </nav>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger
          className="ws-user"
          aria-label={`用户菜单，${user}`}
        >
          <span>{Array.from(user)[0]}</span>
          <span>
            <strong>{user}</strong>
            <small>{role}</small>
          </span>
          <ChevronsUpDown size={16} />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className="ws-user-menu"
            side="top"
            align="start"
            sideOffset={4}
          >
            <DropdownMenu.Item disabled={logoutDisabled} onSelect={onLogout}>
              <LogOut size={16} />
              退出登录
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </>
  );
}

export function AppShell(props: ShellProps) {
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
  const title =
    props.title ??
    item?.children?.find((c) => c.href === active)?.label ??
    item?.label;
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
        <AppSidebar {...props} />
      </aside>
      <div className="ws-inset">
        <header className="top ws-top">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="ws-desktop"
            aria-label="切换导航"
            aria-expanded={!hidden}
            onClick={() => setHidden(!hidden)}
          >
            <PanelLeft />
          </Button>
          <Dialog.Root open={mobile} onOpenChange={setMobile}>
            <Dialog.Trigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="ws-mobile"
                aria-label="切换导航"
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
                <Dialog.Title className="sr-only">主导航</Dialog.Title>
                <Dialog.Close className="ws-close" aria-label="关闭导航">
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
                <span>{section}</span>
                <ChevronRight size={13} />
              </>
            )}
            <strong>{title}</strong>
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
