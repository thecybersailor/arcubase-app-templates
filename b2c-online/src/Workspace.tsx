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
import { useI18n, LanguageSwitch } from "./i18n";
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
  LogOut,
  Menu,
  Search,
  MessagesSquare,
  PanelLeft,
  Layers,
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

const menu = [
  ["Home", House],
  ["Orders", ShoppingBag],
  ["Returns", Undo2, "Orders"],
  ["Products", Tag],
  ["Collections", Folder, "Products"],
  ["Inventory", Package, "Products"],
  ["Customers", Users],
  ["Discounts", BadgePercent],
  ["Content", Files],
  ["Finance", Wallet],
  ["Analytics", ChartNoAxesCombined],
  ["Support", MessagesSquare],
  ["Online Store", Store],
  ["Settings", Settings],
] as const;
type Page = (typeof menu)[number][0];
const warehouse = new Set<Page>(["Home", "Orders", "Products", "Inventory"]);
function decode(segment: string) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return "";
  }
}
export function Workspace(session: Session) {
  const { t, locale } = useI18n();
  const { data, leave } = session;
  const manager = data.role === "manager";
  const shop = data.shops[0];
  const pages = menu.filter(([name]) => manager || warehouse.has(name));

  const { hash, requestLeave, pending, cancelLeave } = useWorkspaceHash();
  const [name, rawId, ...extra] = hash.slice(1).split("?")[0].split("/");
  const page = pages.find(([p]) => p === decode(name || "Home"))?.[0];
  const id = rawId == null ? undefined : decode(rawId);
  const parent =
    page === "Returns"
      ? "Orders"
      : page === "Inventory" || page === "Collections"
        ? "Products"
        : page;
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
  const toggle = useRef<HTMLButtonElement>(null);
  const [notice, notify] = useState("");
  const days = queryParam("days") === "30" ? 30 : 7;
  function focusSearch() {
    if (window.matchMedia("(max-width: 760px)").matches) setDrawer(true);
    else collapse(false);
    if (input.current?.offsetWidth) return input.current.focus();
    requestAnimationFrame(() => input.current?.focus());
  }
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
        focusSearch();
      } else if (e.key === "Escape" && drawer) {
        setDrawer(false);
        toggle.current?.focus();
      }
    }
    const screen = window.matchMedia("(max-width: 760px)");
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
  }, [drawer]);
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
  const currency = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: shop.currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const money = (v: bigint) =>
    currency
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
      const result = await session.run(ref, args);
      if (
        !(
          result &&
          typeof result === "object" &&
          "status" in result &&
          result.status === "failed"
        )
      )
        notify("Changes saved");
      return result;
    },
  };
  const orders = [...data.orders].sort((a, b) => b.placedAt - a.placedAt);
  const ready = orders.filter(
    (o) => fulfillment(data, o) === "Ready to ship",
  ).length;
  const dashboard = page === "Home" || page === "Analytics";
  const add =
    page === "Products" || page === "Home"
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
          return variants.length && !p.title.toLowerCase().includes(term)
            ? variants.map((v) => ({
                label: p.title + " · " + v.sku,
                type: "Product",
                href: productHref(p._id, v._id),
              }))
            : [{ label: p.title, type: "Product", href: productHref(p._id) }];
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
            (r.type === "Page" && t(r.label).toLowerCase().includes(term)),
        )
        .slice(0, 9);
  const Icon = menu.find(([name]) => name === page)?.[1] ?? Layers;
  const invalid =
    !page ||
    extra.length ||
    (id !== undefined &&
      (!id ||
        !["Collections", "Discounts", "Products", "Orders"].includes(page) ||
        (page === "Products" && id === "new" && !manager)));
  function dismiss() {
    setSearch("");
    setDrawer(false);
  }
  return (
    <div
      className={
        "merchant-shell" +
        (collapsed ? " minimized" : "") +
        (drawer ? " expanded" : "")
      }
    >
      <div className="mobile-nav">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          ref={toggle}
          aria-label={t("Toggle menu")}
          aria-expanded={drawer}
          onClick={() => setDrawer(!drawer)}
        >
          <Menu />
        </Button>
        <span>{shop.name}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t("Open search")}
          onClick={focusSearch}
        >
          <Search />
        </Button>
      </div>
      {drawer && (
        <Button
          type="button"
          variant="ghost"
          className="menu-shade"
          aria-label={t("Dismiss menu")}
          onClick={dismiss}
        />
      )}
      <nav className="sidebar" aria-label={t("Store navigation")}>
        <div className="sidebar-brand">
          <Layers />
          <b>Arcubase</b>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="desktop-toggle"
            aria-label={t(collapsed ? "Expand sidebar" : "Collapse sidebar")}
            onClick={() => collapse(!collapsed)}
          >
            <PanelLeft />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="drawer-close"
            aria-label={t("Close menu")}
            onClick={dismiss}
          >
            <X />
          </Button>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="mini-search"
          aria-label={t("Open search")}
          onClick={focusSearch}
        >
          <Search />
        </Button>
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
          <InputGroup className="border-transparent bg-[#1e1e1e]">
            <InputGroupInput
              className="text-white placeholder:text-neutral-300"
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
                <Kbd className="bg-white/10 text-neutral-300">⌘ K</Kbd>
              </InputGroupAddon>
            )}
          </InputGroup>
          {search.trim() && (
            <div className="search-results">
              {results.length ? (
                results.map((r) => (
                  <a key={r.href} href={r.href} onClick={dismiss}>
                    <span>{r.type === "Page" ? t(r.label) : r.label}</span>
                    <small>{t(r.type)}</small>
                  </a>
                ))
              ) : (
                <p>{t("No matching records")}</p>
              )}
            </div>
          )}
        </div>
        <div className="menu-pages">
          {pages.map(([name, Item, group]) => {
            if (group && parent !== group) return null;
            return (
              <div
                key={name}
                className={name === "Settings" ? "settings-nav" : ""}
              >
                {name === "Online Store" && <h4>{t("Sales channels")}</h4>}
                <a
                  href={"#" + encodeURIComponent(name)}
                  aria-label={t(name)}
                  title={t(name)}
                  className={group ? "subpage" : ""}
                  aria-current={page === name ? "page" : undefined}
                  onClick={dismiss}
                >
                  <Item />
                  <span>{t(name)}</span>
                  {name === "Orders" && ready > 0 && (
                    <small aria-hidden>{ready}</small>
                  )}
                </a>
              </div>
            );
          })}
        </div>
        <LanguageSwitch />
        <div className="identity">
          <b title={shop.name}>{shop.name.slice(0, 2).toUpperCase()}</b>
          <span>
            {shop.name}
            {!leave && <small>{t("Local demo")}</small>}
          </span>
          {leave && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t("Sign out")}
              onClick={() => {
                requestLeave(leave);
              }}
            >
              <LogOut />
            </Button>
          )}
        </div>
      </nav>
      <main className="workspace" key={hash.split("?")[0]} inert={drawer}>
        {invalid ? (
          <div>
            <h1>{t("Page unavailable")}</h1>
            <a className="link" href={"#" + encodeURIComponent(page ?? "Home")}>
              {t("Back to {page}", { page: t(page ?? "Home") })}
            </a>
          </div>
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
              <h1>
                <Icon />
                {t(page!)}
              </h1>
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
              <OrderList {...context} orders={orders} />
            ) : page === "Returns" ? (
              <Returns {...context} />
            ) : page === "Finance" ||
              page === "Customers" ||
              page === "Support" ? (
              <People {...context} page={page} />
            ) : page === "Settings" ? (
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
                <h3>{t("Locations")}</h3>
                {data.locations.map((l) => (
                  <p key={l._id}>
                    {l.name} · {l.code}
                  </p>
                ))}
                <a className="link" href="#Inventory">
                  {t("Manage inventory")}
                </a>
              </Card>
            ) : (
              <Catalog {...context} page={page} />
            )}
          </>
        )}
      </main>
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
