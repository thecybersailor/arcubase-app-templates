import EcommerceChart from "./components/ecommerce-chart1";
import { useEffect, useState } from "react";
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
  ChevronRight,
  Layers,
  CalendarDays,
  Plus,
  Truck,
  Undo2,
  Box,
} from "lucide-react";
import {
  type Session,
  type Panel,
  type Context,
  Photo,
  Link,
  date,
  Details,
  Action,
  minor,
  decimal,
} from "./ui";
import { OrderList, OrderDetail, Returns, fulfillment } from "./Orders";
import { Catalog, CatalogForm } from "./Catalog";
import { People, Person } from "./People";
import { api } from "../arcubase/_generated/api";

const menu = [
  ["Home", House],
  ["Orders", ShoppingBag],
  ["Returns", null],
  ["Products", Tag],
  ["Collections", null],
  ["Inventory", null],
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
export function Workspace(session: Session) {
  const { data, leave } = session;
  const manager = data.role === "manager";
  const shop = data.shops[0];
  const pages = menu.filter(([name]) => manager || warehouse.has(name));
  const fromHash = () =>
    pages.find(
      ([name]) => "#" + encodeURIComponent(name) === location.hash,
    )?.[0] ?? "Home";
  const [page, setPage] = useState<Page>(fromHash);
  const [panel, open] = useState<Panel | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [search, setSearch] = useState("");
  const [notice, notify] = useState("");
  const [days, setDays] = useState(7);
  useEffect(() => {
    const sync = () => {
      setPage(fromHash());
      open(null);
      setDrawer(false);
      setSearch("");
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [manager]);
  useEffect(() => {
    if (notice) {
      const id = setTimeout(() => notify(""), 2400);
      return () => clearTimeout(id);
    }
  }, [notice]);
  if (!shop)
    return (
      <p role="alert">
        Configure a shop before opening the merchant workspace.
      </p>
    );
  function go(name: Page) {
    location.hash = name;
    setSearch("");
    setDrawer(false);
    open(null);
  }
  const currency = new Intl.NumberFormat("en-US", {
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
  const results = [
    ...pages.map(([name]) => ({
      label: name,
      type: "Page",
      show: () => go(name),
    })),
    ...orders.map((o) => ({
      label: o.number + " · " + o.shippingAddress.recipient + " · " + o.email,
      type: "Order",
      show: () => open({ view: "order", id: o._id }),
    })),
    ...data.productVariants.map((v) => ({
      label:
        data.products.find((p) => p._id === v.productId)?.title + " · " + v.sku,
      type: "Product",
      show: () => open({ view: "item", id: v.productId }),
    })),
    ...data.customers.map((c) => ({
      label: c.displayName + " · " + c.email,
      type: "Customer",
      show: () => open({ view: "customer", id: c._id }),
    })),
  ]
    .filter((r) => r.label.toLowerCase().includes(search.trim().toLowerCase()))
    .slice(0, 9);
  const Icon = menu.find(([name]) => name === page)?.[1] ?? Layers;
  return (
    <>
      <div className="top">
        <button
          aria-label="Toggle menu"
          className="hamburger"
          onClick={() => setDrawer(!drawer)}
        >
          <Menu />
        </button>
        <div className="brand">
          <Layers />
          Arcubase
        </div>
        <div className="finder">
          <label className="search">
            <Search />
            <input
              type="search"
              placeholder="Search"
              aria-label="Search store"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setSearch("");
                if (e.key === "Enter" && search && results[0]) {
                  results[0].show();
                  setSearch("");
                }
              }}
              onBlur={() => setTimeout(() => setSearch(""), 175)}
            />
          </label>
          {search && (
            <section>
              {results.length ? (
                results.map((r, i) => (
                  <button
                    key={i}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      r.show();
                      setSearch("");
                    }}
                  >
                    {r.label}
                    <small>{r.type}</small>
                  </button>
                ))
              ) : (
                <p>No matching records</p>
              )}
            </section>
          )}
        </div>
        <div className="identity">
          {!leave && <small>Local demo</small>}
          <span>{shop.name}</span>
          <b>{shop.name.slice(0, 2).toUpperCase()}</b>
          {leave && (
            <button aria-label="Sign out" onClick={leave}>
              <LogOut />
            </button>
          )}
        </div>
      </div>
      {drawer && (
        <button
          aria-label="Dismiss menu"
          className="shade"
          onClick={() => setDrawer(false)}
        />
      )}
      <nav className={drawer ? "shown" : ""}>
        {pages.map(([name, Icon]) => (
          <div key={name} className={name === "Settings" ? "bottom" : ""}>
            {name === "Online Store" && <h4>Sales channels</h4>}
            <button
              className={!Icon ? "child" : ""}
              aria-current={name === page ? "page" : undefined}
              onClick={() => go(name)}
            >
              {Icon && <Icon />}
              {name}
              {name === "Orders" && ready > 0 && (
                <small aria-hidden>{ready}</small>
              )}
            </button>
          </div>
        ))}
      </nav>
      <main className="workspace">
        <div className="page-title">
          <h1>
            <Icon />
            {page}
          </h1>
          {dashboard && (
            <label className="period">
              <CalendarDays />
              <select
                aria-label="Date range"
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
              >
                <option value={7}>Last 7 days</option>
                <option value={30}>Last 30 days</option>
              </select>
            </label>
          )}
          {manager && add && (
            <button className="primary" onClick={() => open({ view: add })}>
              <Plus />
              Add {add}
            </button>
          )}
        </div>
        {dashboard ? (
          <Overview
            {...context}
            {...{ days, go, ready }}
            analytics={page === "Analytics"}
          />
        ) : page === "Orders" ? (
          <OrderList {...context} orders={orders} />
        ) : page === "Returns" ? (
          <Returns {...context} />
        ) : page === "Finance" || page === "Customers" || page === "Support" ? (
          <People {...context} page={page} />
        ) : page === "Settings" ? (
          <section className="pad">
            <h2>Store details</h2>
            <Action
              label="Save settings"
              submit={(v) =>
                context.run(api.admin.settings, {
                  name: v("name"),
                  shippingMinor: minor(v("shipping")),
                })
              }
            >
              <label>
                Store name
                <input required name="name" defaultValue={shop.name} />
              </label>
              <label>
                Shipping rate ({shop.currency})
                <input
                  required
                  name="shipping"
                  defaultValue={decimal(shop.shippingMinor)}
                />
              </label>
            </Action>
            <h3>Locations</h3>
            {data.locations.map((l) => (
              <p key={l._id}>
                {l.name} · {l.code}
              </p>
            ))}
            <button onClick={() => go("Inventory")}>Manage inventory</button>
          </section>
        ) : (
          <Catalog {...context} page={page} />
        )}
      </main>
      {panel && (
        <Details
          key={JSON.stringify(panel)}
          title={
            {
              order: "Order details",
              stock: "Adjust inventory",
              product: "Add product",
              item: "Product details",
              customer: "Customer details",
              ticket: "Support ticket",
              collection: "Add collection",
              location: "Add location",
              discount: "Add discount",
            }[panel.view]
          }
          close={() => open(null)}
        >
          {panel.view === "order" ? (
            <OrderDetail {...context} id={panel.id} />
          ) : panel.view === "customer" || panel.view === "ticket" ? (
            <Person {...context} panel={panel} />
          ) : (
            <CatalogForm {...context} panel={panel} />
          )}
        </Details>
      )}
      {notice && !panel && (
        <div role="status" className="notice">
          {notice}
        </div>
      )}
    </>
  );
}

function Overview(
  ctx: Context & {
    days: number;
    go: (page: Page) => void;
    analytics: boolean;
    ready: number;
  },
) {
  const { data, money, days, analytics, go, ready, open } = ctx;
  const dates = Array.from({ length: days }, (_, i) => {
    const day = new Date();
    day.setHours(0, 0, 0, 0);
    return day.setDate(day.getDate() + i - days + 1);
  });
  const orders = data.orders
    .filter((o) => o.placedAt >= dates[0] && o.status !== "cancelled")
    .sort((a, b) => b.placedAt - a.placedAt);
  if (data.role === "fulfillment")
    return (
      <>
        <section className="tasks">
          <button onClick={() => go("Orders")}>
            <Truck />
            {ready} ready to ship
            <ChevronRight />
          </button>
          <button onClick={() => go("Inventory")}>
            <Box />
            Inventory
            <ChevronRight />
          </button>
        </section>
        <section>
          <header>
            <h2>Recent orders</h2>
          </header>
          <OrderList {...ctx} orders={orders} compact />
        </section>
      </>
    );
  const total = orders.reduce((sum, o) => sum + o.totalMinor, 0n);
  const amount = dates.map((day, i) =>
    orders
      .filter(
        (o) => o.placedAt >= day && o.placedAt < (dates[i + 1] ?? Infinity),
      )
      .reduce((sum, o) => sum + o.totalMinor, 0n),
  );
  const chartData = dates.map((start, i) => {
    const lo = new Date(start),
      hi = new Date(start);
    lo.setDate(lo.getDate() - days);
    hi.setDate(hi.getDate() - days + 1);
    const prior = data.orders
      .filter(
        (o) =>
          o.status !== "cancelled" &&
          o.placedAt >= lo.getTime() &&
          o.placedAt < hi.getTime(),
      )
      .reduce((n, o) => n + o.totalMinor, 0n);
    return {
      day: date(start),
      current: Number(amount[i]) / 100,
      previous: Number(prior) / 100,
      exact: amount[i],
      prior,
    };
  });
  const products = data.products
    .map((product) => ({
      product,
      count: data.orderLines
        .filter(
          (l) =>
            orders.some((o) => o._id === l.orderId) &&
            data.productVariants.some(
              (v) => v._id === l.variantId && v.productId === product._id,
            ),
        )
        .reduce((sum, l) => sum + l.quantity, 0n),
    }))
    .filter((p) => p.count > 0n)
    .sort((a, b) => Number(b.count - a.count));
  const metrics = [
    ["Order value", money(total)],
    ["Orders", orders.length],
    ["Items ordered", products.reduce((s, p) => s + p.count, 0n)],
    [
      "Average order value",
      money(
        orders.length
          ? (total + BigInt(orders.length >> 1)) / BigInt(orders.length)
          : 0n,
      ),
    ],
  ];
  return (
    <>
      <section className="metrics">
        {metrics.map(([label, value]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </section>
      {!analytics && (
        <section className="tasks">
          <button onClick={() => go("Orders")}>
            <Truck />
            {ready} ready to ship
            <ChevronRight />
          </button>
          {data.role === "manager" && (
            <button onClick={() => go("Returns")}>
              <Undo2 />
              {
                data.returns.filter(
                  (r) => r.status !== "rejected" && r.status !== "received",
                ).length
              }{" "}
              pending returns
              <ChevronRight />
            </button>
          )}
          <button onClick={() => go("Inventory")}>
            <Box />
            {
              data.inventoryLevels.filter((l) => l.onHand <= l.committed).length
            }{" "}
            out of stock
            <ChevronRight />
          </button>
        </section>
      )}
      <div className="reports">
        <EcommerceChart
          chartData={chartData}
          money={money}
          currency={data.shops[0].currency}
        />
        <section>
          <header>
            <h2>Top products</h2>
            <small>Units ordered</small>
          </header>
          {products.length ? (
            products
              .slice(0, analytics ? undefined : 4)
              .map(({ product, count }) => (
                <button
                  key={product._id}
                  className="rank"
                  onClick={() => open({ view: "item", id: product._id })}
                >
                  <Photo product={product} />
                  <span>{product.title}</span>
                  <strong>{count}</strong>
                </button>
              ))
          ) : (
            <p>No items ordered</p>
          )}
        </section>
      </div>
      <section>
        <header>
          <h2>Recent orders</h2>
          <Link onClick={() => go("Orders")}>View all</Link>
        </header>
        <OrderList {...ctx} orders={orders.slice(0, 6)} compact />
      </section>
      <small>
        Order value includes shipping and discounts. Cancelled orders are
        excluded. Refunds are recorded separately.
      </small>
    </>
  );
}
