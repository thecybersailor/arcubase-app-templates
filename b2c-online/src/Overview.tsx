import {
  Truck,
  Undo2,
  Box,
  ChevronRight,
  Wallet,
  ShoppingBag,
  Package,
  ReceiptText,
} from "lucide-react";
import EcommerceChart from "./components/ecommerce-chart1";
import { OrderList, pendingReturn } from "./Orders";
import { outOfStockCount } from "./Catalog";
import { type Context, Photo } from "./ui";
import { useI18n } from "./i18n";
import { productHref, queryParam, setParam } from "./navigation";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";

const metricIcons = [Wallet, ShoppingBag, Package, ReceiptText];

export function Overview(
  ctx: Context & {
    days: number;
    analytics: boolean;
    ready: number;
  },
) {
  const { t, date } = useI18n();
  const { data, days, analytics, ready } = ctx;
  const currencies = [
    ...new Set([data.shops[0].currency, ...data.orders.map((o) => o.currency)]),
  ];
  const filter = queryParam("currency");
  const currency = currencies.includes(filter) ? filter : currencies[0];
  const money = (amount: bigint) => ctx.money(amount, currency);
  const dates = Array.from({ length: days }, (_, i) => {
    const day = new Date();
    day.setHours(0, 0, 0, 0);
    return day.setDate(day.getDate() + i - days + 1);
  });
  const recentOrders = data.orders
    .filter((o) => o.placedAt >= dates[0] && o.status !== "cancelled")
    .sort((a, b) => b.placedAt - a.placedAt);

  const orders = recentOrders.filter((o) => o.currency === currency);
  const tasks = (
    <div className="tasks">
      <a href="#Orders?status=Ready+to+ship">
        <Truck />
        {t("{count} ready to ship", { count: ready })}
        <ChevronRight />
      </a>
      {data.role === "manager" && (
        <a href="#Returns?status=pending">
          <Undo2 />
          {t("{count} pending returns", {
            count: data.returns.filter(pendingReturn).length,
          })}
          <ChevronRight />
        </a>
      )}
      <a href="#Inventory?status=out">
        <Box />
        {t("{count} out of stock", { count: outOfStockCount(data) })}
        <ChevronRight />
      </a>
    </div>
  );
  const recent = (
    <section className="recent-orders">
      <header>
        <h2>{t("Recent orders")}</h2>
        <a className="link" href="#Orders">
          {t("View all")}
        </a>
      </header>
      <OrderList
        {...ctx}
        orders={data.role === "manager" ? orders.slice(0, 6) : recentOrders}
        compact
      />
    </section>
  );
  if (data.role === "fulfillment")
    return (
      <>
        {tasks}
        {recent}
      </>
    );
  const total = orders.reduce((sum, o) => sum + o.totalMinor, 0n);
  const amount = (analytics ? dates : []).map((day, i) =>
    orders
      .filter(
        (o) => o.placedAt >= day && o.placedAt < (dates[i + 1] ?? Infinity),
      )
      .reduce((sum, o) => sum + o.totalMinor, 0n),
  );
  const chartData = (analytics ? dates : []).map((start, i) => {
    const lo = new Date(start),
      hi = new Date(start);
    lo.setDate(lo.getDate() - days);
    hi.setDate(hi.getDate() - days + 1);
    const prior = data.orders
      .filter(
        (o) =>
          o.currency === currency &&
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
    [t("Order value"), money(total)],
    [t("Orders"), orders.length],
    [t("Items ordered"), products.reduce((s, p) => s + p.count, 0n)],
    [
      t("Average order value"),
      money(
        orders.length
          ? (total + BigInt(orders.length >> 1)) / BigInt(orders.length)
          : 0n,
      ),
    ],
  ];

  const ranking = (
    <section>
      <header>
        <h2>{t("Top products")}</h2>
        <small>{t("Units ordered")}</small>
      </header>
      {products.length ? (
        products
          .slice(0, analytics ? undefined : 4)
          .map(({ product, count }) => (
            <a
              key={product._id}
              className="rank"
              href={productHref(product._id)}
            >
              <Photo product={product} />
              <span>{product.title}</span>
              <strong>{count}</strong>
            </a>
          ))
      ) : (
        <p>{t("No items ordered")}</p>
      )}
    </section>
  );
  const sum = (
    field: "itemsMinor" | "shippingMinor" | "discountMinor" | "taxMinor",
  ) => orders.reduce((n, o) => n + (o[field] ?? 0n), 0n);
  const previousStart = new Date(dates[0]);
  previousStart.setDate(previousStart.getDate() - days);
  return (
    <>
      {analytics ? (
        <small>
          {date(dates[0])} – {date(dates[days - 1])} {t("compared with")}{" "}
          {date(+previousStart)} – {date(dates[0] - 1)} · {currency}
        </small>
      ) : (
        tasks
      )}
      {currencies.length > 1 && (
        <label>
          {t("Order currency")}{" "}
          <NativeSelect
            aria-label={t("Order currency")}
            value={currency}
            onChange={(e) => setParam("currency", e.target.value)}
          >
            {currencies.map((code) => (
              <NativeSelectOption key={code} value={code}>
                {code}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
      )}
      <section className="metrics">
        {metrics.map(([label, value], index) => {
          const Icon = metricIcons[index];
          return (
            <div key={label}>
              <span>
                <Icon size={16} aria-hidden="true" />
                {label}
              </span>
              <strong>{value}</strong>
            </div>
          );
        })}
      </section>
      {analytics && (
        <div className="reports">
          <EcommerceChart
            chartData={chartData}
            money={money}
            currency={currency}
          />
          <section className="breakdown">
            <header>
              <h2>{t("Order value breakdown")}</h2>
            </header>
            <dl>
              <div>
                <dt>{t("Items")}</dt>
                <dd>{money(sum("itemsMinor"))}</dd>
              </div>
              <div>
                <dt>{t("Discounts")}</dt>
                <dd>{money(-sum("discountMinor"))}</dd>
              </div>
              <div>
                <dt>{t("Shipping")}</dt>
                <dd>{money(sum("shippingMinor"))}</dd>
              </div>
              {!!sum("taxMinor") && (
                <div>
                  <dt>{t("Tax")}</dt>
                  <dd>{money(sum("taxMinor"))}</dd>
                </div>
              )}
              <div>
                <dt>{t("Order value")}</dt>
                <dd>{money(total)}</dd>
              </div>
              <div>
                <dt>{t("Previous {count} days", { count: days })}</dt>
                <dd>{money(chartData.reduce((s, d) => s + d.prior, 0n))}</dd>
              </div>
            </dl>
          </section>
        </div>
      )}
      <div className="reports summary-grid">
        {recent}
        {ranking}
      </div>
      <small>
        {t(
          "Order value includes shipping, tax and discounts. Cancelled orders are excluded. Refunds are recorded separately.",
        )}
      </small>
    </>
  );
}
