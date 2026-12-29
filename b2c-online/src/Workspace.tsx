import { MerchantInbox } from "./MerchantInbox";
import { TrackingQueue } from "./TrackingQueue";
import { useCommerceCall } from "./commerceCall";
import { Benefits } from "./Benefits";
import { Aftercare } from "./Aftercare";
import { Care } from "./Care";
import { Banners } from "./Banners";
import {
  Star,
  ReceiptText,
  Gift,
  PanelsTopLeft,
  ClipboardCheck,
} from "lucide-react";
import { Tags } from "./Tags";
import { Imports } from "./Imports";
import { Integrations } from "./Integrations";
import { FileInput, Plug, History } from "lucide-react";
import { Audit } from "./Audit";
import { getFunctionName } from "arcubase/server";
import { AccessSettings } from "./Settings";
import { ContentDetail } from "./SharedContent";
import { UserMenu } from "./components/UserMenu.js";
import type { ServiceClient } from "@arcubase-packages/auth-service-ts";
import { Dialog } from "radix-ui";
import { McpConnect } from "./components/McpConnect";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { useI18n } from "./i18n";
import { useEffect, useState, useRef } from "react";
import {
  Wallet,
  House,
  ShoppingBag,
  Tag,
  Users,
  BadgePercent,
  Files,
  ChartNoAxesCombined,
  Store,
  Settings,
  ChevronRight,
  ChevronsLeft,
  ChevronDown,
  BriefcaseBusiness,
  Boxes,
  UsersRound,
  Wrench,
  Bot,
  Search,
  MessagesSquare,
  PanelLeft,
  CalendarDays,
  Plus,
  Folder,
  Package,
  Undo2,
  X,
} from "lucide-react";
import {
  type Session,
  type Panel,
  type Context,
  Details,
  Action,
  minor,
  decimal,
} from "./ui";
import { OrderList, OrderDetail, Returns, fulfillment } from "./Orders";
import {
  Catalog,
  CatalogForm,
  CatalogPage,
  ProductDetail,
  NewProduct,
} from "./Catalog";
import { People, Person } from "./People";
import { api } from "../arcubase/_generated/api";

import {
  productHref,
  orderHref,
  queryParam,
  setParam,
  useWorkspaceHash,
} from "./navigation";
import { Overview } from "./Overview";
import "./shell.css";

const navigation = [
  {
    title: "Business management",
    icon: BriefcaseBusiness,
    links: [
      ["Home", House],
      ["Orders", ShoppingBag],
      ["Returns", Undo2],
      ["Aftercare", ClipboardCheck],
      ["Invoices", ReceiptText],
    ],
  },
  {
    title: "Product management",
    icon: Boxes,
    links: [
      ["Products", Tag],
      ["Collections", Folder],
      ["Inventory", Package],
      ["Reviews", Star],
    ],
  },
  {
    title: "Customer management",
    icon: UsersRound,
    links: [
      ["Customers", Users],
      ["Support", MessagesSquare],
      ["Discounts", BadgePercent],
      ["Benefits", Gift],
    ],
  },
  {
    title: "Store performance",
    icon: ChartNoAxesCombined,
    links: [
      ["Finance", Wallet],
      ["Analytics", ChartNoAxesCombined],
    ],
  },
  {
    title: "Sales channels",
    icon: Store,
    links: [
      ["Online Store", Store],
      ["Banners", PanelsTopLeft],
      ["Content", Files],
    ],
  },
  {
    title: "Store tools",
    icon: Wrench,
    links: [
      ["Tags", Tag],
      ["Imports", FileInput],
      ["Audit log", History],
      ["Integrations", Plug],
    ],
  },
] as const;
const menu = [
  ...navigation.map((group) => group.links).flat(),
  ["Settings", Settings],
  ["MCP", Bot],
] as const;
type Page = (typeof menu)[number][0];
const warehouse = new Set<Page>(["Home", "Orders", "Products", "Inventory"]);
function revealCurrentPage(link: HTMLAnchorElement | null) {
  const list = link?.closest(".ws-scroll");
  if (!link || !list) return;
  const bounds = list.getBoundingClientRect();
  const item = link.getBoundingClientRect();
  if (item.bottom > bounds.bottom || item.top < bounds.top) {
    list.scrollTop +=
      item.top - bounds.top - (list.clientHeight - item.height) / 2;
  }
}
function decode(segment: string) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return "";
  }
}
export function Workspace({
  authClient,
  ...session
}: Session & { authClient?: ServiceClient }) {
  const { t, locale } = useI18n();
  const { data, leave } = session;
  const manager = data.role === "manager";
  const shop = data.shops[0];
  const pages = menu.filter(([name]) =>
    name === "MCP" ? !!authClient : manager || warehouse.has(name),
  );
  const account = authClient?.getSession()?.user;
  const member =
    account?.username || account?.email || account?.id || t("Local demo");
  const label = (name: string) =>
    name === "MCP" ? t("MCP & Agents") : t(name);

  const { hash, requestLeave, pending, cancelLeave } = useWorkspaceHash();
  const [name, rawId, ...extra] = hash.slice(1).split("?")[0].split("/");
  const page = pages.find(([p]) => p === decode(name || "Home"))?.[0];
  const id = rawId == null ? undefined : decode(rawId);
  const section = navigation.find((group) =>
    group.links.some(([key]) => key === page),
  );
  const CurrentIcon = pages.find(([key]) => key === page)?.[1];
  const [closed, setClosed] = useState<string[]>([]);
  useEffect(() => {
    if (section)
      setClosed((prev) =>
        prev.includes(section.title)
          ? prev.filter((key) => key !== section.title)
          : prev,
      );
  }, [page, section]);
  const call = useCommerceCall(session);
  const merchantTools = { call, zh: locale === "zh-CN" };
  const [localPanel, setLocalPanel] = useState<Panel | null>(null);
  const customer = page === "Customers" && queryParam("customer");
  const ticket = page === "Support" && queryParam("ticket");
  const panel: Panel | null =
    customer && data.customers.some((c) => c._id === customer)
      ? { view: "customer", id: customer }
      : ticket && data.supportTickets.some((t) => t._id === ticket)
        ? { view: "ticket", id: ticket }
        : localPanel;
  function open(p: Panel | null) {
    if (p?.view === "customer" || p?.view === "ticket") setParam(p.view, p.id);
    else if (customer || ticket) setParam(customer ? "customer" : "ticket", "");
    else setLocalPanel(p);
  }
  const [collapsed, collapse] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [search, setSearch] = useState("");
  const drafts = useRef(new Map<string, { body: string; visible: boolean }>());
  const input = useRef<HTMLInputElement>(null);
  const [notice, notify] = useState("");
  const days = queryParam("days") === "30" ? 30 : 7;
  useEffect(() => {
    function keyboard(e: KeyboardEvent) {
      if (
        document.querySelector(
          ':is([role="dialog"],[role="alertdialog"])[data-state="open"]',
        )
      )
        return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
      }
    }
    const screen = window.matchMedia("(max-width: 767px)");
    function resetDrawer() {
      setDrawer(false);
      setSearch("");
    }
    screen.addEventListener("change", resetDrawer);
    window.addEventListener("keydown", keyboard);
    return () => {
      screen.removeEventListener("change", resetDrawer);
      window.removeEventListener("keydown", keyboard);
    };
  }, []);
  useEffect(() => {
    setDrawer(false);
    setSearch("");
    setLocalPanel(null);
  }, [hash.split("?")[0]]);
  useEffect(() => {
    if (notice) {
      const id = setTimeout(() => notify(""), 2400);
      return () => clearTimeout(id);
    }
  }, [notice]);
  if (!shop)
    return (
      <Alert variant="destructive">
        <AlertDescription>
          {t("Configure a shop before opening the merchant workspace.")}
        </AlertDescription>
      </Alert>
    );
  const currency = (currencyCode: string) =>
    new Intl.NumberFormat(locale, {
      style: "currency",
      currency: currencyCode,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  const shopCurrency = currency(shop.currency);
  const money = (v: bigint, currencyCode = shop.currency) =>
    (currencyCode === shop.currency ? shopCurrency : currency(currencyCode))
      .formatToParts(v < 0n ? -(-v / 100n) || -0 : v / 100n)
      .map((part) =>
        part.type === "fraction"
          ? decimal(v < 0n ? -v : v).split(".")[1]
          : part.value,
      )
      .join("");
  const context: Context = {
    ...session,
    open,
    money,
    run: async (ref, args) => {
      const method = getFunctionName(ref);
      const result = await session.run(ref, args);
      if (
        method === "care:markRead" ||
        method === "imports:step" ||
        method === "admin:prepareMedia" ||
        method === "admin:uploadedMedia"
      )
        return result;
      if (
        !(
          result &&
          typeof result === "object" &&
          "status" in result &&
          result.status === "failed"
        )
      )
        notify(
          method === "payments:lookup"
            ? "Gateway query requested"
            : "Changes saved",
        );
      return result;
    },
  };
  const orders = [...data.orders].sort((a, b) => b.placedAt - a.placedAt);
  const ready = orders.filter(
    (o) => fulfillment(data, o) === "Ready to ship",
  ).length;
  const dashboard = page === "Home" || page === "Analytics";
  const add =
    page === "Content"
      ? "shared content"
      : page === "Products" || page === "Home"
        ? "product"
        : page === "Collections"
          ? "collection"
          : page === "Inventory"
            ? "location"
            : page === "Discounts"
              ? "discount"
              : null;

  const term = search.trim().toLowerCase();
  const results = !term
    ? []
    : [
        ...pages.map(([name]) => ({
          label: name,
          type: "Page",
          href: "#" + encodeURIComponent(name),
        })),
        ...orders.map((o) => ({
          label: [o.number, o.shippingAddress.recipient, o.email]
            .filter(Boolean)
            .join(" · "),
          type: "Order",
          href: orderHref(o._id),
        })),
        ...data.products.flatMap((p) => {
          const variants = data.productVariants.filter(
            (v) => v.productId === p._id,
          );
          const metadata = [
            p.details?.brand,
            p.details?.productType,
            p.details?.category,
            ...(p.details?.tags ?? []),
          ]
            .filter(Boolean)
            .join(" · ");
          return variants.length &&
            ![p.title, metadata].some((text) =>
              text.toLowerCase().includes(term),
            )
            ? variants.map((v) => ({
                label: [p.title, v.sku, v.barcode].filter(Boolean).join(" · "),
                type: "Product",
                href: productHref(p._id, v._id),
              }))
            : [
                {
                  label: metadata.toLowerCase().includes(term)
                    ? [p.title, metadata].filter(Boolean).join(" · ")
                    : p.title,
                  type: "Product",
                  href: productHref(p._id),
                },
              ];
        }),
        ...(manager
          ? data.customers.map((c) => ({
              label: c.displayName + " · " + c.email,
              type: "Customer",
              href: "#Customers?customer=" + encodeURIComponent(c._id),
            }))
          : []),
      ]
        .filter(
          (r) =>
            r.label.toLowerCase().includes(term) ||
            (r.type === "Page" && label(r.label).toLowerCase().includes(term)),
        )
        .slice(0, 9);
  const invalid =
    !page ||
    extra.length ||
    (id !== undefined &&
      (!id ||
        !["Collections", "Discounts", "Products", "Orders", "Content"].includes(
          page,
        ) ||
        (page === "Products" && id === "new" && !manager)));
  function dismiss() {
    setSearch("");
    setDrawer(false);
  }
  const sidebar = (
    <>
      <div className="ws-brand identity">
        <svg className="ws-mark" viewBox="0 0 32 32" aria-hidden="true">
          <path
            fill="currentColor"
            d="M1 26 13 5h7L8 26zm11 0 10-17 9 17h-7l-2.5-5-3 5z"
          />
        </svg>
        <div>
          <strong title={shop.name}>{shop.name}</strong>
          <small>{t("Merchant workspace")}</small>
        </div>
        <button
          type="button"
          className="ws-fold"
          aria-label={t("Collapse sidebar")}
          aria-expanded
          onClick={() => collapse(true)}
        >
          <ChevronsLeft size={16} />
        </button>
      </div>
      <nav aria-label={t("Store navigation")}>
        <div className="ws-scroll">
          {navigation.map(({ title, links }) => {
            const items = links.filter(([key]) =>
              pages.some(([name]) => key === name),
            );
            if (!items.length) return null;
            const expanded = !closed.includes(title);
            return (
              <div key={title} className="ws-group">
                <button
                  type="button"
                  className="ws-group-title"
                  aria-label={t("{section} navigation", { section: t(title) })}
                  aria-expanded={expanded}
                  onClick={() =>
                    setClosed((prev) =>
                      expanded
                        ? [...prev, title]
                        : prev.filter((key) => key !== title),
                    )
                  }
                >
                  {t(title)}
                  <ChevronDown aria-hidden="true" />
                </button>
                {expanded && (
                  <div className="ws-branches">
                    {items.map(([name, Item]) => (
                      <a
                        key={name}
                        ref={page === name ? revealCurrentPage : undefined}
                        href={"#" + encodeURIComponent(name)}
                        aria-label={t(name)}
                        aria-current={page === name ? "page" : undefined}
                        onClick={dismiss}
                      >
                        <span className="ws-symbol">
                          <Item aria-hidden="true" />
                        </span>
                        <span>{t(name)}</span>
                        {name === "Orders" && ready > 0 && (
                          <span className="ws-count" aria-hidden>
                            {ready}
                          </span>
                        )}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="ws-group ws-settings">
          {pages.map(
            ([name, Item]) =>
              (name === "Settings" || name === "MCP") && (
                <a
                  key={name}
                  href={"#" + name}
                  aria-current={page === name ? "page" : undefined}
                  onClick={dismiss}
                >
                  <Item />
                  <span>{label(name)}</span>
                </a>
              ),
          )}
        </div>
      </nav>
      <div className="merchant-profile">
        <UserMenu
          user={member}
          role={t(manager ? "Store manager" : "Fulfillment staff")}
          onLogout={
            leave
              ? () => {
                  dismiss();
                  requestLeave(leave);
                }
              : undefined
          }
        />
        <MerchantInbox {...context} dismiss={dismiss} />
      </div>
    </>
  );
  return (
    <div className="ws-shell merchant-shell" data-collapsed={collapsed}>
      <aside className="ws-side">{sidebar}</aside>
      <div className="ws-inset">
        <header className="ws-top">
          {collapsed && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="ws-desktop"
              aria-expanded={!collapsed}
              aria-label={t("Expand sidebar")}
              onClick={() => collapse(false)}
            >
              <PanelLeft />
            </Button>
          )}
          <div className="mobile-nav">
            <Dialog.Root open={drawer} onOpenChange={setDrawer}>
              <Dialog.Trigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("Toggle menu")}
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
                  <Dialog.Title className="sr-only">
                    {t("Store navigation")}
                  </Dialog.Title>
                  <Dialog.Close
                    className="ws-close"
                    aria-label={t("Close menu")}
                  >
                    <X size={16} />
                  </Dialog.Close>
                  {sidebar}
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          </div>
          <div className="ws-crumb">
            {section && (
              <>
                <span>
                  <section.icon size={16} />
                  {t(section.title)}
                </span>
                <ChevronRight size={13} />
              </>
            )}
            <strong>
              {CurrentIcon && <CurrentIcon size={16} />}
              {invalid ? t("Page unavailable") : label(page!)}
            </strong>
          </div>
          <div
            className="finder"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setSearch("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape" && search) {
                e.stopPropagation();
                setSearch("");
                input.current?.focus();
                return;
              }
              if (!results.length || e.nativeEvent.isComposing) return;
              const links = [...e.currentTarget.querySelectorAll("a")];
              const index = links.findIndex((a) => a === e.target);
              if (e.key === "Enter" && index < 0) links[0]?.click();
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const next =
                  e.key === "ArrowDown"
                    ? (index + 1) % links.length
                    : index < 0
                      ? links.length - 1
                      : index - 1;
                (links[next] ?? input.current)?.focus();
              }
            }}
          >
            <InputGroup className="bg-white shadow-none">
              <InputGroupInput
                type="search"
                ref={input}
                aria-label={t("Search store")}
                placeholder={t("Search")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <InputGroupAddon className="text-neutral-400">
                <Search />
              </InputGroupAddon>
              {!search && (
                <InputGroupAddon align="inline-end">
                  <Kbd className="bg-stone-100 text-stone-500">⌘ K</Kbd>
                </InputGroupAddon>
              )}
            </InputGroup>
            {search.trim() && (
              <div className="search-results">
                {results.length ? (
                  results.map((r) => (
                    <a key={r.href} href={r.href} onClick={dismiss}>
                      <span>
                        {r.type === "Page" ? label(r.label) : r.label}
                      </span>
                      <small>{t(r.type)}</small>
                    </a>
                  ))
                ) : (
                  <p>{t("No matching records")}</p>
                )}
              </div>
            )}
          </div>
        </header>
        <main
          className="ws-page workspace"
          key={hash.split("?")[0]}
          inert={drawer}
        >
          {invalid ? (
            <div>
              <h1>{t("Page unavailable")}</h1>
              <a
                className="link"
                href={"#" + encodeURIComponent(page ?? "Home")}
              >
                {t("Back to {page}", { page: t(page ?? "Home") })}
              </a>
            </div>
          ) : page === "MCP" ? (
            authClient && <McpConnect authClient={authClient} member={member} />
          ) : page === "Content" && id ? (
            <ContentDetail {...context} id={id} />
          ) : page === "Products" && id ? (
            id === "new" ? (
              <NewProduct {...context} />
            ) : (
              <ProductDetail
                {...context}
                id={id}
                variantId={queryParam("variant") || undefined}
              />
            )
          ) : (page === "Collections" || page === "Discounts") && id ? (
            <CatalogPage {...context} page={page} id={id} />
          ) : page === "Orders" && id ? (
            <OrderDetail {...context} id={id} />
          ) : (
            <>
              <div className="page-title">
                <h1>{t(page!)}</h1>
                {dashboard && (
                  <Field className="period">
                    <FieldLabel className="sr-only" htmlFor="dashboard-days">
                      {t("Date range")}
                    </FieldLabel>
                    <CalendarDays aria-hidden />
                    <NativeSelect
                      id="dashboard-days"
                      className="pl-[34px] font-medium"
                      value={days}
                      onChange={(e) =>
                        setParam(
                          "days",
                          e.target.value === "7" ? "" : e.target.value,
                        )
                      }
                    >
                      <NativeSelectOption value={7}>
                        {t("Last {count} days", { count: 7 })}
                      </NativeSelectOption>
                      <NativeSelectOption value={30}>
                        {t("Last {count} days", { count: 30 })}
                      </NativeSelectOption>
                    </NativeSelect>
                  </Field>
                )}

                {manager &&
                  add &&
                  (add !== "location" ? (
                    <Button asChild>
                      <a
                        href={
                          add === "product"
                            ? "#Products/new"
                            : "#" + page + "/new"
                        }
                      >
                        <Plus />
                        {t("Add " + add)}
                      </a>
                    </Button>
                  ) : (
                    <Button type="button" onClick={() => open({ view: add })}>
                      <Plus />
                      {t("Add " + add)}
                    </Button>
                  ))}
              </div>
              {dashboard ? (
                <Overview
                  {...context}
                  {...{ days, ready }}
                  analytics={page === "Analytics"}
                />
              ) : page === "Orders" ? (
                <>
                  <OrderList {...context} orders={orders} />
                  <TrackingQueue {...context} />
                </>
              ) : page === "Benefits" ? (
                <Benefits {...merchantTools} />
              ) : page === "Aftercare" ? (
                <Aftercare {...merchantTools} />
              ) : page === "Reviews" || page === "Invoices" ? (
                <Care
                  {...merchantTools}
                  key={page}
                  section={page === "Reviews" ? "reviews" : "invoices"}
                />
              ) : page === "Banners" ? (
                <Banners {...merchantTools} context={context} />
              ) : page === "Returns" ? (
                <Returns {...context} />
              ) : page === "Finance" ||
                page === "Customers" ||
                page === "Support" ? (
                <People {...context} page={page} />
              ) : page === "Tags" ? (
                <Tags {...context} />
              ) : page === "Imports" ? (
                <Imports {...context} />
              ) : page === "Integrations" ? (
                <Integrations {...context} />
              ) : page === "Audit log" ? (
                <Audit {...context} />
              ) : page === "Settings" ? (
                <>
                  <Card className="pad block border-0">
                    <h2>{t("Store details")}</h2>
                    <Action
                      label="Save settings"
                      submit={(v) =>
                        context.run(api.admin.settings, {
                          name: v("name"),
                          shippingMinor: minor(v("shipping")),
                        })
                      }
                    >
                      <Field>
                        <FieldLabel htmlFor="store-name">
                          {t("Store name")}
                        </FieldLabel>
                        <Input
                          id="store-name"
                          required
                          name="name"
                          defaultValue={shop.name}
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="shipping-rate">
                          {t("Shipping rate")} ({shop.currency})
                        </FieldLabel>
                        <Input
                          id="shipping-rate"
                          required
                          name="shipping"
                          defaultValue={decimal(shop.shippingMinor)}
                        />
                      </Field>
                    </Action>
                  </Card>
                  <AccessSettings {...context} />
                </>
              ) : (
                <Catalog {...context} page={page} />
              )}
            </>
          )}
        </main>
      </div>
      {panel && (
        <Details
          key={JSON.stringify(panel)}
          title={
            {
              stock: "Adjust inventory",
              customer: "Customer details",
              ticket: "Support ticket",

              location: "Add location",
            }[panel.view]
          }
          close={() => open(null)}
        >
          {panel.view === "customer" || panel.view === "ticket" ? (
            <Person {...context} panel={panel} drafts={drafts.current} />
          ) : (
            <CatalogForm {...context} panel={panel} />
          )}
        </Details>
      )}
      {pending && (
        <AlertDialog
          open
          onOpenChange={(open) => {
            if (!open) cancelLeave();
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {t("Discard unsaved changes?")}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {t("Your edits will be lost if you leave this page.")}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("Keep editing")}</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={pending.proceed}
              >
                {t("Discard")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
      {notice && !panel && (
        <div role="status" className="notice">
          {t(notice)}
        </div>
      )}
    </div>
  );
}
